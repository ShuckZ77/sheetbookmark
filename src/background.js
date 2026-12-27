import { SHEET_NAME, UNINSTALL_FORM_URL } from './config.js';
import { AuthError, getToken, invalidateToken, rememberAccount } from './lib/auth.js';
import { api, detectBrowser, detectOs, flattenTree, folderPathOf, isSyncable } from './lib/browser.js';
import {
  appendRows,
  locateRow,
  ensureLayout,
  isTrashed,
  listTabs,
  renameTab,
  updateNoteCell,
  createSheet,
  ensureOwnTab,
  findAppSheets,
  readAllTabs,
  readTabRows,
  resolveTabTitle,
  sanitizeTabTitle,
  sheetExists,
  SheetsError,
} from './lib/sheets.js';
import { searchRows } from './lib/search.js';
import * as store from './lib/store.js';

const SYNC_ALARM = 'sync';
const FLUSH_DEBOUNCE_MS = 1500;
const CACHE_TTL_MS = 60_000;
const IMPORT_FOLDER = 'SheetBookmark';
const REVIEW_AFTER_SAVES = 20;
const REVIEW_AFTER_MS = 7 * 24 * 3600e3;
const OFFLINE_MESSAGE = 'You appear to be offline — changes are queued and will upload automatically.';

/** Interval modes run a standing alarm; instant mode schedules one only while the queue is non-empty. */
const ALARM_MINUTES = { 15: 15, 60: 60, 480: 480, 1440: 1440 };

/**
 * The browser's own bookmark sync can fire hundreds of onCreated events at once, and
 * each handler does a read-modify-write of the seen set and the queue. Serialising
 * those critical sections is what keeps them from clobbering each other.
 */
const withLock = (() => {
  let tail = Promise.resolve();
  return (task) => {
    const run = tail.then(task, task);
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  };
})();

let environmentPromise;
const environment = () =>
  (environmentPromise ??= Promise.all([detectBrowser(), detectOs()]).then(([browser, os]) => ({ browser, os })));

async function buildRow({ title, url, note = '', folder = '', source, timestamp }) {
  const [{ browser, os }, { profileLabel }] = await Promise.all([environment(), store.getSettings()]);
  return {
    timestamp: timestamp ?? store.toStamp(),
    title,
    note,
    folder,
    browser,
    profile: profileLabel,
    os,
    source,
    url,
    id: crypto.randomUUID(),
  };
}

/** '!' when sign-in is needed; a count when bookmarks are waiting in manual mode. */
async function updateBadge() {
  const [{ needsAuth, syncMode }, queue] = await Promise.all([store.getSettings(), store.getQueue()]);
  if (needsAuth) {
    await api.action.setBadgeBackgroundColor({ color: '#d97706' });
    await api.action.setBadgeText({ text: '!' });
  } else if (syncMode === 'manual' && queue.length) {
    await api.action.setBadgeBackgroundColor({ color: '#2563eb' });
    await api.action.setBadgeText({ text: String(Math.min(queue.length, 99)) });
  } else {
    await api.action.setBadgeText({ text: '' });
  }
}

async function setNeedsAuth(needsAuth) {
  await store.setSettings({ needsAuth });
  await updateBadge();
}

/**
 * Runs a Sheets call, refreshing the token once if the API rejects it as stale (401).
 * A 403 for missing/revoked scope (e.g. the consent checkbox was skipped, or access was
 * revoked at myaccount.google.com) invalidates the token and surfaces as a sign-in-again
 * prompt instead of a dead-end error.
 */
async function callSheets(operation, { interactive = false, choose = false } = {}) {
  const token = await getToken({ interactive, choose });
  try {
    const result = await operation(token);
    if ((await store.getSettings()).sheetId) await rememberAccount(token);
    return result;
  } catch (error) {
    if (error instanceof SheetsError && error.status === 403 && /insufficient|PERMISSION_DENIED/i.test(error.message)) {
      await invalidateToken();
      throw new AuthError(
        'Google access is missing or was revoked. Sign in again and tick the checkbox allowing ' +
          'SheetBookmark to manage its spreadsheet.',
        { needsInteraction: true },
      );
    }
    if (error instanceof SheetsError && error.status === 404) {
      // A 404 on our own sheet usually means the user deleted it in Drive. Confirm,
      // then drop the connection (queue survives) instead of failing forever.
      const { sheetId, account } = await store.getSettings();
      if (sheetId && !(await sheetExists(token, sheetId).catch(() => true))) {
        // Without a known account this may simply be the wrong one, which cannot see the
        // sheet either. Never forget the sheet on that evidence.
        if (!account) {
          await invalidateToken();
          throw new AuthError(
            'This Google account cannot open your bookmark sheet. Sign in again and choose the account that owns it.',
            { needsInteraction: true },
          );
        }
        await store.setSettings({ sheetId: '', tabId: null, importDone: false });
        await updateBadge();
        throw new SheetsError(
          'Your bookmark sheet is no longer reachable — it may have been deleted in Drive. ' +
            'Open settings and press Connect; pending bookmarks are kept and will upload after.',
          404,
        );
      }
    }
    if (!(error instanceof SheetsError) || error.status !== 401) throw error;
    await invalidateToken();
    return operation(await getToken({ interactive }));
  }
}

// --- Own tab ----------------------------------------------------------------

/**
 * Returns the current title of this install's tab, surviving both renames (the id is
 * what we stored, so the new title is simply picked up) and outright deletion (the tab
 * is recreated). Never guesses by name once a tabId exists.
 */
async function ensureOwnTabLive(token) {
  const { sheetId, tabId, tabName, profileLabel } = await store.getSettings();

  if (tabId != null) {
    const title = await resolveTabTitle(token, sheetId, tabId);
    if (title) {
      if (title !== tabName) await store.setSettings({ tabName: title });
      return title;
    }
  }

  const wanted = sanitizeTabTitle(tabName || profileLabel || (await environment()).browser);
  const tab = await ensureOwnTab(token, sheetId, wanted);
  await store.setSettings({ tabId: tab.tabId, tabName: tab.title });
  return tab.title;
}

// --- Queue ------------------------------------------------------------------

let flushTimer;

function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flush().catch((error) => {
      console.error('[sheetbookmark] flush failed', error);
      store.logError('flush', error);
    });
  }, FLUSH_DEBOUNCE_MS);
}

let ownUrlsCache = null; // { at, set } — short-lived so a bookmark storm shares one read
const OWN_URLS_TTL_MS = 5000;

/** The install's own-tab URL set, memoized briefly. Invalidated whenever a flush writes. */
async function ownTabUrlSet() {
  if (ownUrlsCache && Date.now() - ownUrlsCache.at < OWN_URLS_TTL_MS) return ownUrlsCache.set;
  const { sheetId } = await store.getSettings();
  const set = await callSheets(async (token) => {
    const title = await ensureOwnTabLive(token);
    const rows = await readTabRows(token, sheetId, title);
    return new Set(rows.filter((row) => row.url).map((row) => store.normalizeUrl(row.url)));
  });
  ownUrlsCache = { at: Date.now(), set };
  return set;
}

/**
 * The seen-set is a CACHE of the sheet, not a truth of its own. When a candidate is
 * about to be refused as already-saved, this re-checks the install's own tab: a row the
 * user deleted from the sheet un-learns its URL, and the save proceeds. Offline or
 * signed out, it silently trusts the cache — worst case is a refusal, never a duplicate.
 * The own-tab read is memoized (F5) so a storm of already-seen onCreated events cannot
 * hold the lock through hundreds of sequential network reads.
 */
async function unlearnDeletedRows(seen, hits) {
  const { sheetId } = await store.getSettings();
  if (!sheetId) return;
  try {
    const ownUrls = await ownTabUrlSet();
    const queued = new Set((await store.getQueue()).map((row) => store.normalizeUrl(row.url)));
    for (const candidate of hits) {
      const key = store.normalizeUrl(candidate.url);
      if (!ownUrls.has(key) && !queued.has(key)) seen.delete(key);
    }
  } catch {
    // network/auth unavailable: keep the cached view
  }
}

/** Adds every not-yet-seen candidate to the queue. Returns how many were new. */
async function record(candidates, { verify = false, count = false } = {}) {
  const result = await withLock(async () => {
    const seen = await store.getSeen();

    if (verify) {
      const hits = candidates.filter((candidate) => seen.has(store.normalizeUrl(candidate.url)));
      if (hits.length) await unlearnDeletedRows(seen, hits);
    }

    const rows = [];

    for (const candidate of candidates) {
      const key = store.normalizeUrl(candidate.url);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(await buildRow(candidate));
    }

    if (rows.length) await store.saveQueueAndSeen([...(await store.getQueue()), ...rows], seen);

    return { added: rows.length, skipped: candidates.length - rows.length, rows };
  });

  if (count && result.added) await store.countSaves(result.added);

  await updateBadge();
  await updateRetryAlarm();
  return result;
}

let flushing = false;

async function flush({ interactive = false } = {}) {
  // Claimed before the first await: otherwise the debounce timer, the alarm and a
  // Save click could each read the same queue and append every row three times.
  if (flushing) return { ok: true, skipped: true, queued: true };
  flushing = true;

  try {
    const pending = await store.getQueue();
    if (!pending.length) return { ok: true, written: 0 };

    const { sheetId } = await store.getSettings();
    if (!sheetId) return { ok: false, error: 'Not connected' };

    // Append in chunks, removing each chunk from the queue AS IT LANDS. If a later
    // chunk fails, the retry re-appends only the rows that never made it — no dup (F2).
    let landed = 0; // survives callSheets' 401 retry, so finished chunks are never re-sent
    let ownTitle = '';
    await callSheets(async (token) => {
      const title = await ensureOwnTabLive(token);
      ownTitle = title;
      // Read where each column sits right now: the user may have moved or added columns.
      const layout = await ensureLayout(token, sheetId, title);
      for (let i = landed; i < pending.length; i += 500) {
        const chunk = pending.slice(i, i + 500);
        await appendRows(token, sheetId, title, chunk, layout);
        landed = i + chunk.length;

        // If a note was edited AFTER we snapshotted this chunk but before we drop it
        // from the queue, we just wrote the stale note — correct that one cell (F3).
        const wroteNote = new Map(chunk.map((row) => [row.id, row.note ?? '']));
        const reEdited = [];
        await withLock(async () => {
          const queue = await store.getQueue();
          for (const row of queue) {
            if (wroteNote.has(row.id) && (row.note ?? '') !== wroteNote.get(row.id)) {
              reEdited.push({ id: row.id, note: row.note ?? '' });
            }
          }
          await store.setQueue(queue.filter((row) => !wroteNote.has(row.id)));
        });
        for (const edit of reEdited) {
          const found = await locateRow(token, sheetId, title, edit.id);
          if (found) await updateNoteCell(token, sheetId, title, found.noteCell, edit.note);
        }
      }
      ownUrlsCache = null; // own tab changed — drop the memo (F5)
    }, { interactive });

    await store.setSettings({ lastSyncAt: Date.now() });
    await store.addToCache(pending.map((row) => ({ ...row, tab: ownTitle })));
    await setNeedsAuth(false);
    await updateRetryAlarm();
    return { ok: true, written: pending.length };
  } catch (error) {
    if (error instanceof AuthError && error.needsInteraction) {
      await setNeedsAuth(true);
      return { ok: false, needsAuth: true, error: error.message };
    }
    if (error instanceof AuthError && error.transient) return { ok: false, error: OFFLINE_MESSAGE };
    throw error;
  } finally {
    flushing = false;
  }
}

// --- Sync scheduling --------------------------------------------------------

async function configureAlarm() {
  const { syncMode } = await store.getSettings();
  await api.alarms.clear(SYNC_ALARM);
  const minutes = ALARM_MINUTES[syncMode];
  if (minutes) api.alarms.create(SYNC_ALARM, { periodInMinutes: minutes });
  else await updateRetryAlarm();
}

/**
 * Resource gentleness: in instant mode the worker is woken for retries ONLY while
 * bookmarks are actually waiting. Empty queue → no alarm → zero background wakeups.
 */
async function updateRetryAlarm() {
  const { syncMode } = await store.getSettings();
  if (syncMode in ALARM_MINUTES) return; // interval modes own the alarm
  const queue = await store.getQueue();
  const { sheetId } = await store.getSettings();
  if (queue.length && sheetId && syncMode === 'instant') {
    api.alarms.create(SYNC_ALARM, { periodInMinutes: 1 });
  } else {
    await api.alarms.clear(SYNC_ALARM);
  }
}

// --- Message handlers -------------------------------------------------------

async function handleStatus() {
  const [settings, { browser }, queue] = await Promise.all([store.getSettings(), environment(), store.getQueue()]);
  const { sheetId, profileLabel, needsAuth, syncMode, lastSyncAt, tabName } = settings;
  const { saveCount, firstUsedAt, reviewDismissed } = settings;
  // Asked once, and only of people who have really used it: 20 saves over at least a week.
  const askReview =
    !reviewDismissed && saveCount >= REVIEW_AFTER_SAVES && firstUsedAt > 0 && Date.now() - firstUsedAt >= REVIEW_AFTER_MS;

  return {
    ok: true,
    connected: Boolean(sheetId),
    needsAuth,
    profile: profileLabel || browser,
    sheetId,
    tabName,
    browser,
    syncMode,
    lastSyncAt,
    queued: queue.length,
    askReview,
    sheetTrashed: settings.sheetTrashed,
  };
}

/**
 * Optional (off by default): a save made with the extension also becomes a bookmark in
 * the browser's own list. The new bookmark's onCreated echo is suppressed, so it is not
 * read back as a second save, and a page that is already bookmarked is left alone.
 */
async function starInBrowser({ title, url }) {
  try {
    if (!(await store.getSettings()).starInBrowser) return;
    if ((await api.bookmarks.search({ url })).length) return;
    await store.suppressEcho([store.normalizeUrl(url)]);
    await api.bookmarks.create({ title, url });
  } catch (error) {
    await store.logError('browser-star', error); // the save itself must not fail over this
  }
}

/**
 * The profile label names this browser in every row. Once connected it also renames this
 * browser's tab in the sheet, so "Firefox — Home PC" shows up where the user looks for it.
 */
async function handleSetLabel({ label }) {
  const profileLabel = String(label ?? '').trim().slice(0, 80);
  await store.setSettings({ profileLabel });

  const { sheetId, tabId, tabName } = await store.getSettings();
  const title = sanitizeTabTitle(profileLabel);
  if (!sheetId || tabId == null || !profileLabel || title === tabName) return { ok: true, tabName };

  const outcome = await callSheets(async (token) => {
    const tabs = await listTabs(token, sheetId);
    if (!tabs.some((tab) => tab.tabId === tabId)) return { ok: true, tabName }; // tab gone; the next save recreates it under the new label
    if (tabs.some((tab) => tab.title === title && tab.tabId !== tabId)) {
      return { ok: false, error: `Another tab in your sheet is already named “${title}”. Choose a different name.` };
    }
    await renameTab(token, sheetId, tabId, title);
    return { ok: true, tabName: title, renamed: true };
  }, { interactive: true });

  if (outcome.renamed) {
    await store.setSettings({ tabName: title });
    const cache = await store.getCache();
    if (cache?.rows?.length) {
      // Cached rows remember which tab they came from; note edits look them up by that name.
      const rows = cache.rows.map((row) => (row.tab === tabName ? { ...row, tab: title } : row));
      await api.storage.local.set({ rowCache: { rows, at: cache.at } });
    }
  }
  return outcome;
}

/** An explicit toolbar click always writes immediately, whatever the sync mode. */
async function handleSaveTab({ tab, source = 'toolbar' }) {
  if (!isSyncable(tab?.url)) return { ok: false, error: 'unsupported' };

  const { added, rows } = await record([
    {
      title: tab.title || tab.url,
      url: tab.url,
      note: (tab.note ?? '').slice(0, 500),
      source,
    },
  ], { verify: true, count: true });
  if (!added) return { ok: true, deduped: true };
  await starInBrowser(rows[0]);

  let result;
  try {
    result = await flush();
  } catch (error) {
    await store.logError('save-flush', error);
    result = { ok: false, error: error.message };
  }
  if (result.needsAuth) return result;
  if (!result.ok) {
    // The bookmark is safely queued and the retry alarm is armed — the save did NOT
    // fail, only the upload is deferred. Tell the user the truth.
    const { tabName } = await store.getSettings();
    return { ok: true, queued: true, row: { ...rows[0], tab: tabName } };
  }

  // Hand the row back (tagged like cached rows) so the popup can show it on top
  // instantly. The flush already added it to the cache, without making a partial cache
  // look complete — the popup must never show ONLY this bookmark (F7).
  const { tabName } = await store.getSettings();
  return { ...result, row: { ...rows[0], tab: tabName } };
}

// --- Quick saves: right-click, keyboard shortcut, all open tabs ---------------

const MENU_LINK = 'save-link';
const MENU_PAGE = 'save-page';
const SAVE_COMMAND = 'save-page';
const BADGE_FLASH_MS = 2000;
const MAX_TABS_AT_ONCE = 500;
const EXPORT_CHUNK = 2000;

/** A quick save has no popup to report in, so the toolbar icon answers: ✓ saved, ! not saved. */
async function flashBadge(saved) {
  await api.action.setBadgeBackgroundColor({ color: saved ? '#059669' : '#d97706' });
  await api.action.setBadgeText({ text: saved ? '✓' : '!' });
  setTimeout(() => updateBadge().catch(() => {}), BADGE_FLASH_MS);
}

async function quickSave({ title, url, note = '' }, source) {
  let result;
  try {
    result = await handleSaveTab({ tab: { title: title || url, url, note }, source });
  } catch (error) {
    result = await toErrorResponse(error);
  }
  await flashBadge(Boolean(result.ok));
  return result;
}

/** Menus do not survive an update or a browser restart everywhere, so they are rebuilt each time. */
async function buildMenus() {
  if (!api.contextMenus) return;
  await api.contextMenus.removeAll();
  api.contextMenus.create({ id: MENU_LINK, title: 'Save link to SheetBookmark', contexts: ['link'] });
  api.contextMenus.create({ id: MENU_PAGE, title: 'Save this page to SheetBookmark', contexts: ['page', 'selection'] });
}

/**
 * Saves every http(s) tab it is given, tagged with today's date so the whole set can be
 * found again with one click. Pages already saved are skipped. The popup supplies the
 * tabs, because only it can ask for the permission to read them.
 */
async function handleSaveTabs({ tabs = [] }) {
  const tag = `tabs-${store.toStamp().slice(0, 10)}`;
  const candidates = tabs
    .filter((tab) => isSyncable(tab?.url))
    .slice(0, MAX_TABS_AT_ONCE)
    .map((tab) => ({ title: tab.title || tab.url, url: tab.url, note: `#${tag}`, source: 'tabs' }));
  if (!candidates.length) return { ok: true, added: 0, skipped: 0, tag, rows: [] };

  const { added, skipped, rows } = await record(candidates, { verify: true, count: true });
  let queued = false;
  if (added) {
    try {
      const result = await flush();
      if (result.needsAuth) return result;
      queued = !result.ok;
    } catch (error) {
      await store.logError('save-tabs', error);
      queued = true; // kept in the queue; the retry alarm uploads them
    }
  }
  const { tabName } = await store.getSettings();
  return { ok: true, added, skipped, queued, tag, rows: rows.map((row) => ({ ...row, tab: tabName })) };
}

const flattenTabs = (tabs) => tabs.flatMap((tab) => tab.rows.map((row) => ({ ...row, tab: tab.title })));

/**
 * Reads the whole sheet, refreshes the popup cache, and rebuilds the seen-set from what
 * this install's tab ACTUALLY contains plus the upload queue — so deleting a row in the
 * sheet makes that page saveable again by the next refresh, with zero extra requests.
 */
async function refreshFromSheet({ interactive = false } = {}) {
  const { sheetId, tabId } = await store.getSettings();
  if (!sheetId) return null;

  const [tabs, trashed] = await callSheets(
    (token) => Promise.all([readAllTabs(token, sheetId), isTrashed(token, sheetId)]),
    { interactive },
  );
  const rows = flattenTabs(tabs);
  await store.setCache(rows);
  await store.setSettings({ sheetTrashed: trashed });

  const own = tabs.find((tab) => tab.tabId === tabId);
  if (own) {
    await withLock(async () => {
      const next = new Set(own.rows.filter((row) => row.url).map((row) => store.normalizeUrl(row.url)));
      for (const queued of await store.getQueue()) next.add(store.normalizeUrl(queued.url));
      await store.saveSeen(next);
    });
  }
  return rows;
}

async function handleListRows({ force }) {
  const cache = await store.getCache();
  if (!force && cache?.rows?.length && Date.now() - cache.at < CACHE_TTL_MS) {
    return { ok: true, rows: cache.rows, sheetTrashed: (await store.getSettings()).sheetTrashed };
  }

  const rows = await refreshFromSheet();
  if (!rows) return { ok: false, error: 'Not connected' };
  await setNeedsAuth(false);
  return { ok: true, rows, sheetTrashed: (await store.getSettings()).sheetTrashed };
}

/**
 * Browser → sheet: copies the browser's own bookmark tree into this install's tab. Runs
 * once on connect, and again whenever the user presses "Export my browser bookmarks"
 * (`force`). Pages already in the tab are skipped. Returns how many rows were new.
 */
async function exportBrowserBookmarks({ force = false } = {}) {
  const { importDone } = await store.getSettings();
  if (importDone && !force) return 0;

  const candidates = flattenTree(await api.bookmarks.getTree()).map((bookmark) => ({
    title: bookmark.title,
    url: bookmark.url,
    folder: bookmark.folder,
    source: 'import',
    timestamp: bookmark.dateAdded ? store.toStamp(bookmark.dateAdded) : undefined,
  }));

  // A large library goes up in parts, each uploaded before the next is taken, so the
  // waiting list never holds all of it at once (browsers cap an extension's storage).
  let added = 0;
  for (let start = 0; start < candidates.length; start += EXPORT_CHUNK) {
    const part = await record(candidates.slice(start, start + EXPORT_CHUNK));
    added += part.added;
    if (!part.added) continue;
    const result = await flush({ interactive: true });
    if (!result.ok) return added; // not finished: the rest is taken by the next export
  }
  await store.setSettings({ importDone: true });
  return added;
}

/**
 * Resolves this account's bookmark sheet: the stored one if still alive, else whatever
 * sheet this app previously created — matched by ownership, not by name, so renames and
 * moves in Drive never cause a duplicate. Only with zero candidates is one created; with
 * several (e.g. restored Drive trash) the user picks once.
 */
/** "Chrome — Windows" → "Chrome — Windows 2", the first number no other tab uses. */
function uniqueTabTitle(wanted, taken) {
  for (let n = 2; ; n += 1) {
    const title = `${wanted.slice(0, 76)} ${n}`;
    if (!taken.includes(title)) return title;
  }
}

async function handleConnect({ choice, tabChoice } = {}) {
  const { sheetId: previousSheetId } = await store.getSettings();
  const result = await callSheets(async (token) => {
    const settings = await store.getSettings();

    let sheetId = settings.sheetId && (await sheetExists(token, settings.sheetId)) ? settings.sheetId : null;

    if (!sheetId && choice) {
      if (await sheetExists(token, choice)) sheetId = choice;
      else return { error: 'That sheet is no longer reachable.' };
    }

    if (!sheetId) {
      const candidates = await findAppSheets(token);
      if (candidates.length > 1) {
        return { needsChoice: true, choices: candidates.map(({ id, name }) => ({ id, name })) };
      }
      if (candidates.length === 1) {
        sheetId = candidates[0].id;
      } else {
        const wanted = sanitizeTabTitle(settings.profileLabel || (await environment()).browser);
        const created = await createSheet(token, SHEET_NAME, wanted);
        await store.setSettings({ sheetId: created.sheetId, tabId: created.tabId, tabName: created.title });
        return { sheetId: created.sheetId, ownTitle: created.title };
      }
    }

    // Joining a sheet that already has a tab with this browser's name. It may be this
    // browser's own tab from before, or another computer with the same default name —
    // and guessing wrong would mix two computers' rows in one tab. So: recognise our own
    // tab by its id when we can, and otherwise let the user say which it is, once.
    if (settings.tabId == null) {
      const tabs = await listTabs(token, sheetId);
      const mine = settings.lastTab?.sheetId === sheetId && tabs.find((tab) => tab.tabId === settings.lastTab.tabId);
      if (mine) {
        await store.setSettings({ tabId: mine.tabId, tabName: mine.title });
      } else {
        const wanted = sanitizeTabTitle(settings.tabName || settings.profileLabel || (await environment()).browser);
        if (tabs.some((tab) => tab.title === wanted)) {
          if (tabChoice === 'new') {
            const fresh = uniqueTabTitle(wanted, tabs.map((tab) => tab.title));
            await store.setSettings({ tabName: fresh, profileLabel: fresh });
          } else if (tabChoice !== 'mine') {
            return { needsTabChoice: true, choice: sheetId, tabName: wanted };
          }
        }
      }
    }

    await store.setSettings({ sheetId });
    const ownTitle = await ensureOwnTabLive(token);
    return { sheetId, ownTitle };
  }, { interactive: true, choose: true });

  if (result.needsChoice || result.needsTabChoice || result.error) return { ok: !result.error, ...result };

  // Seed the dedupe set from this install's own tab only — other browsers legitimately
  // hold the same URLs in their tabs, and that must not block this one from saving them.
  const ownRows = await callSheets((token) => readTabRows(token, result.sheetId, result.ownTitle));
  await withLock(async () => {
    // Rebuilt, not extended: a leftover record from a previous sheet or account would make
    // every existing bookmark look saved and leave a new sheet empty.
    const known = [...ownRows, ...(await store.getQueue())].filter((row) => row.url);
    await store.saveSeen(new Set(known.map((row) => store.normalizeUrl(row.url))));
  });

  // A different sheet with nothing of ours in it still needs the one-time import.
  if (!ownRows.length && result.sheetId !== previousSheetId) await store.setSettings({ importDone: false });

  await setNeedsAuth(false);
  let imported = 0;
  try {
    imported = await exportBrowserBookmarks();
  } catch (error) {
    await store.logError('connect-import', error); // connected fine; the import just queued
  }
  await configureAlarm();
  return { ok: true, sheetId: result.sheetId, tabName: result.ownTitle, imported };
}

async function handleSyncNow() {
  const result = await flush({ interactive: true });
  if (!result.ok) return result;

  await refreshFromSheet();
  await store.setSettings({ lastSyncAt: Date.now() });
  return result;
}

async function handleSetSync({ syncMode }) {
  if (syncMode !== 'instant' && syncMode !== 'manual' && !(syncMode in ALARM_MINUTES)) {
    return { ok: false, error: 'Unknown upload timing' };
  }
  await store.setSettings({ syncMode });
  await configureAlarm();
  await updateBadge();
  return { ok: true };
}

async function ensureImportFolder() {
  const matches = await api.bookmarks.search({ title: IMPORT_FOLDER });
  const folder = matches.find((node) => !node.url && node.title === IMPORT_FOLDER);
  if (folder) return folder.id;
  const created = await api.bookmarks.create({ title: IMPORT_FOLDER });
  return created.id;
}

/**
 * Sheet → browser, on explicit request only: pulls bookmarks that other installs' tabs
 * hold and this browser lacks, into a dedicated folder. Never deletes, and marks the
 * URLs as seen first so onCreated does not echo them back into this install's tab.
 */
async function handleImportFromSheet() {
  const { sheetId, tabId } = await store.getSettings();
  if (!sheetId) return { ok: false, error: 'Not connected' };

  const tabs = await callSheets((token) => readAllTabs(token, sheetId), { interactive: true });
  const foreign = tabs.filter((tab) => tab.tabId !== tabId).flatMap((tab) => tab.rows);

  const local = new Set(flattenTree(await api.bookmarks.getTree()).map((b) => store.normalizeUrl(b.url)));
  const fresh = [];
  const picked = new Set();
  for (const row of foreign) {
    if (!isSyncable(row.url)) continue;
    const key = store.normalizeUrl(row.url);
    if (local.has(key) || picked.has(key)) continue;
    picked.add(key);
    fresh.push(row);
  }

  if (!fresh.length) return { ok: true, imported: 0 };

  await withLock(async () => {
    const seen = await store.getSeen();
    for (const key of picked) seen.add(key);
    await store.saveSeen(seen);
  });
  // The bookmarks we're about to create will each fire onCreated; suppress those
  // echoes so they aren't re-appended into THIS install's tab (F1).
  await store.suppressEcho([...picked]);

  const parentId = await ensureImportFolder();
  for (const row of fresh) {
    await api.bookmarks.create({ parentId, title: row.title || row.url, url: row.url });
  }

  return { ok: true, imported: fresh.length, folder: IMPORT_FOLDER };
}

/**
 * Post-save note editing: locate the row by immutable id (survives sorting/deletion in
 * the Sheets UI), rewrite exactly one cell, patch the cache in place. Two tiny API
 * calls, only ever on an explicit click.
 */
async function handleSetNote({ tab, id, note }) {
  const { sheetId } = await store.getSettings();
  if (!sheetId) return { ok: false, error: 'Not connected' };
  if (!id) return { ok: false, error: 'This row was added by hand — edit its note directly in the sheet.' };

  const trimmed = String(note ?? '').trim().slice(0, 500);

  // The row may still be waiting in the upload queue (offline, batch cadence) —
  // edit it there and it flushes with the new note.
  const queued = await withLock(async () => {
    const queue = await store.getQueue();
    const index = queue.findIndex((row) => row.id === id);
    if (index === -1) return false;
    queue[index].note = trimmed;
    await store.setQueue(queue);
    return true;
  });
  if (queued) {
    const cache = await store.getCache();
    if (cache?.rows) {
      await store.setCache(cache.rows.map((row) => (row.id === id ? { ...row, note: trimmed } : row)));
    }
    return { ok: true, note: trimmed };
  }

  let done;
  try {
    done = await callSheets(async (token) => {
      const found = await locateRow(token, sheetId, tab, id);
      if (!found) return false;
      await updateNoteCell(token, sheetId, tab, found.noteCell, trimmed);
      return true;
    }, { interactive: true });
  } catch (error) {
    if (error instanceof SheetsError && error.status === 400 && /parse range|Unable to parse/i.test(error.message)) {
      return { ok: false, error: 'That tab was renamed in the sheet — refresh the list and try again.' };
    }
    throw error;
  }

  if (!done) return { ok: false, error: 'That row no longer exists in the sheet.' };

  const cache = await store.getCache();
  if (cache?.rows) {
    await store.setCache(cache.rows.map((row) => (row.id === id ? { ...row, note: trimmed } : row)));
  }
  return { ok: true, note: trimmed };
}

async function handleDisconnect() {
  await invalidateToken();
  // Remember which tab was ours, so reconnecting to the same sheet picks it up by id
  // without having to ask whether a tab with our name belongs to this browser.
  const { sheetId, tabId } = await store.getSettings();
  const lastTab = sheetId && tabId != null ? { sheetId, tabId } : null;
  await store.setSettings({ sheetId: '', tabId: null, needsAuth: false, account: '', sheetTrashed: false, lastTab });
  const queued = await withLock(() => store.clearSyncRecord());
  await api.alarms.clear(SYNC_ALARM);
  await api.action.setBadgeText({ text: '' });
  return { ok: true, queued };
}

const HANDLERS = {
  status: handleStatus,
  isSaved: async ({ url }) => ({ ok: true, saved: (await store.getSeen()).has(store.normalizeUrl(url)) }),
  saveTab: ({ tab }) => handleSaveTab({ tab }), // the popup may not choose the source
  saveTabs: handleSaveTabs,
  setLabel: handleSetLabel,
  listRows: handleListRows,
  connect: handleConnect,
  disconnect: handleDisconnect,
  setNote: handleSetNote,
  syncNow: handleSyncNow,
  setSync: handleSetSync,
  importFromSheet: handleImportFromSheet,
  exportBookmarks: async () => {
    if (!(await store.isConnected())) return { ok: false, error: 'Not connected' };
    const exported = await exportBrowserBookmarks({ force: true });
    return { ok: true, exported, queued: (await store.getQueue()).length };
  },
  dismissReview: async () => {
    await store.setSettings({ reviewDismissed: true });
    return { ok: true };
  },
  authorize: async () => {
    await getToken({ interactive: true });
    // Signed in is not enough: prove this account can really open the sheet.
    await refreshFromSheet();
    await setNeedsAuth(false);
    await flush();
    return { ok: true };
  },
};

async function toErrorResponse(error) {
  if (error instanceof AuthError && error.needsInteraction) {
    await setNeedsAuth(true);
    return { ok: false, needsAuth: true, error: error.message };
  }
  console.error('[sheetbookmark]', error);
  await store.logError('handler', error);
  let message = error.message;
  if (error instanceof SheetsError && error.status === 429) {
    message = 'Google’s rate limit was reached — everything is queued and will upload automatically.';
  } else if (error?.transient || /fetch|network/i.test(String(error?.message))) {
    message = OFFLINE_MESSAGE;
  }
  return { ok: false, error: message };
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = HANDLERS[message?.type];
  if (!handler) return false;

  handler(message).then(sendResponse, (error) => toErrorResponse(error).then(sendResponse));
  return true;
});

// --- Browser events ---------------------------------------------------------

api.bookmarks.onCreated.addListener(async (_id, node) => {
  const { captureNative, syncMode } = await store.getSettings();
  if (!captureNative || !isSyncable(node?.url)) return;
  // A bookmark we just created during "import from other browsers" — don't echo it back.
  if (await store.consumeEcho(store.normalizeUrl(node.url))) return;

  const { added } = await record([
    {
      title: node.title || node.url,
      url: node.url,
      folder: await folderPathOf(node.parentId),
      source: 'native',
    },
  ], { verify: true, count: true });

  // Interval and manual modes leave the row queued for the alarm or the Sync button.
  if (added && syncMode === 'instant') scheduleFlush();
});

// --- Address-bar search ("sb" + words) --------------------------------------

/** Everything this browser knows locally: rows still waiting to upload, then the sheet copy. */
async function searchableRows() {
  const [cache, queue, { tabName }] = await Promise.all([store.getCache(), store.getQueue(), store.getSettings()]);
  return [...queue.map((row) => ({ ...row, tab: tabName })), ...(cache?.rows ?? [])];
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// Chromium reads suggestion text as XML and rejects a stray "&" or "<"; Firefox shows it as written.
const IS_FIREFOX = typeof api.runtime.getBrowserInfo === 'function';
const omniboxText = (text) =>
  IS_FIREFOX ? text : text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function openFromAddressBar(url, disposition) {
  if (disposition === 'currentTab') await api.tabs.update({ url });
  else await api.tabs.create({ url, active: disposition !== 'newBackgroundTab' });
}

if (api.omnibox) {
  api.omnibox.setDefaultSuggestion({ description: 'Search your saved links: type a few words, or #tag' });

  api.omnibox.onInputChanged.addListener(async (text, suggest) => {
    try {
      const rows = searchRows(await searchableRows(), text, 6);
      suggest(
        rows.map((row) => ({
          content: row.url,
          description: omniboxText([row.title || row.url, hostOf(row.url)].filter(Boolean).join(' — ')),
        })),
      );
    } catch (error) {
      store.logError('address-bar', error);
    }
  });

  api.omnibox.onInputEntered.addListener(async (text, disposition) => {
    try {
      // A chosen suggestion arrives as its URL; plain words open the best match, or the sheet.
      let url = isSyncable(text) ? text : searchRows(await searchableRows(), text, 1)[0]?.url;
      if (!url) {
        const { sheetId } = await store.getSettings();
        if (!sheetId) return;
        url = `https://docs.google.com/spreadsheets/d/${sheetId}`;
      }
      if (isSyncable(url)) await openFromAddressBar(url, disposition);
    } catch (error) {
      store.logError('address-bar', error);
    }
  });
}

api.contextMenus?.onClicked.addListener((info, tab) => {
  const note = (info.selectionText ?? '').trim().slice(0, 500);
  if (info.menuItemId === MENU_LINK) {
    // Chromium does not report the link's text, so the address stands in as the title.
    quickSave({ title: info.linkText?.trim(), url: info.linkUrl, note }, 'menu');
  } else if (info.menuItemId === MENU_PAGE) {
    quickSave({ title: tab?.title, url: info.pageUrl || tab?.url, note }, 'menu');
  }
});

api.commands?.onCommand.addListener(async (command) => {
  if (command !== SAVE_COMMAND) return;
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  await quickSave({ title: tab?.title, url: tab?.url }, 'shortcut');
});

/** Asks "why?" when the extension is removed — only if the publisher set a form address. */
function setUninstallForm() {
  if (UNINSTALL_FORM_URL) api.runtime.setUninstallURL?.(UNINSTALL_FORM_URL);
}

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== SYNC_ALARM) return;
  flush().catch((error) => {
    console.error('[sheetbookmark] scheduled flush failed', error);
    store.logError('alarm-sync', error);
  });
});

// Anything that escapes every handler still lands in the on-device journal.
globalThis.addEventListener?.('unhandledrejection', (event) => {
  store.logError('unhandled', event.reason).catch(() => {});
});

api.runtime.onStartup.addListener(() => {
  setUninstallForm();
  buildMenus().catch(() => {});
  configureAlarm().catch(() => {});
});

api.runtime.onInstalled.addListener(async (details) => {
  setUninstallForm();
  await buildMenus().catch(() => {});
  await configureAlarm();
  if (details.reason === 'install' && !(await store.isConnected())) {
    await api.runtime.openOptionsPage();
  }
});
