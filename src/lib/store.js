import { api } from './browser.js';

/**
 * Local settings, the pending write queue, and the record of what has already been
 * synced. All of it lives in storage.local rather than storage.sync on purpose: the
 * profile label must differ between two Chrome profiles signed into the same Google
 * account, and storage.sync would happily overwrite it across them.
 *
 * The sheet id is discovered or created on connect, never entered by the user. Each
 * install owns one tab in that sheet, tracked by numeric tabId so renames in the Sheets
 * UI cannot break writes. syncMode: 'instant' pushes seconds after capture; a number of
 * minutes ('15'…'1440') batches on that interval; 'manual' only moves on Sync now.
 */
const DEFAULTS = {
  sheetId: '',
  tabId: null,
  tabName: '',
  profileLabel: '',
  captureNative: true,
  syncMode: 'instant',
  lastSyncAt: 0,
  importDone: false,
  needsAuth: false,
  account: '', // the Google account that owns the sheet; stays on this device
  saveCount: 0, // bookmarks this install saved by hand; only gates the one-time review prompt
  firstUsedAt: 0,
  reviewDismissed: false,
  lastTab: null, // { sheetId, tabId } of the tab this install wrote to before Disconnect
  sheetTrashed: false,
  starInBrowser: false, // also add a browser bookmark when saving with the button
};

const SEEN_KEY = 'seenUrls';
const SEEN_CAP = 100_000; // ~a few MB of URL strings; past any realistic bookmark count (F12)
const QUEUE_KEY = 'queue';
const CACHE_KEY = 'rowCache';

const TRACKING_PREFIX = /^(utm_|mc_|_hs)/i;
// 'si'/'spm' removed: they are meaningful content params on some sites, and stripping
// them globally would dedupe two DIFFERENT pages together and wrongly refuse a save (F13).
const TRACKING_EXACT = new Set(['fbclid', 'gclid', 'gbraid', 'wbraid', 'msclkid', 'igshid', 'mkt_tok']);

/**
 * Produces a comparison key, not something to store or navigate to. It drops the
 * fragment, the `www.` prefix and known tracking parameters, so the same article
 * bookmarked from a newsletter link and from search does not land in the sheet twice.
 */
export function normalizeUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return (raw ?? '').trim().toLowerCase();
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return url.href;

  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  url.hash = '';
  url.username = '';
  url.password = '';
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) {
    url.port = '';
  }

  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PREFIX.test(key) || TRACKING_EXACT.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  url.searchParams.sort();

  const serialized = url.toString();
  return url.pathname === '/' && !url.search ? serialized.replace(/\/$/, '') : serialized;
}

/**
 * Timestamps are written as the browser's own local wall-clock time with an explicit
 * UTC offset (2026-12-27T14:05:00+01:00) — readable in the sheet and still an exact,
 * machine-parseable instant. Rows written before 1.0.5 carry +05:30 and stay valid.
 */
export function toStamp(when = Date.now()) {
  const date = new Date(when);
  const pad = (number) => String(number).padStart(2, '0');
  const offset = -date.getTimezoneOffset(); // minutes east of UTC
  const size = Math.abs(offset);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${offset < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(size % 60)}`
  );
}

export async function getSettings() {
  const stored = await api.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...stored };
}

export async function setSettings(patch) {
  await api.storage.local.set(patch);
}

/** Connected means a sheet has been created or found and its id stored. */
export async function isConnected() {
  const { sheetId } = await getSettings();
  return Boolean(sheetId);
}

/** Normalised URLs already written to the sheet, newest last. */
export async function getSeen() {
  const { [SEEN_KEY]: list = [] } = await api.storage.local.get(SEEN_KEY);
  return new Set(list);
}

export async function saveSeen(seen) {
  await api.storage.local.set({ [SEEN_KEY]: [...seen].slice(-SEEN_CAP) });
}

export async function getQueue() {
  const { [QUEUE_KEY]: queue = [] } = await api.storage.local.get(QUEUE_KEY);
  return queue;
}

export async function setQueue(queue) {
  await api.storage.local.set({ [QUEUE_KEY]: queue });
}

/**
 * One write for both, so they cannot disagree: if the browser refuses it (storage full),
 * nothing is marked as saved that is not also waiting to upload.
 */
export async function saveQueueAndSeen(queue, seen) {
  await api.storage.local.set({ [QUEUE_KEY]: queue, [SEEN_KEY]: [...seen].slice(-SEEN_CAP) });
}

export async function getCache() {
  const { [CACHE_KEY]: cache = null } = await api.storage.local.get(CACHE_KEY);
  return cache;
}

const CACHE_CAP = 5000;

// Bounded: a collaborator bloating a shared tab must not blow storage.local or the
// worker's memory. Kept by date, not by position: tabs arrive in sheet order, so a
// positional cut could drop the bookmark saved a minute ago from the first tab.
function capRows(rows) {
  const newestFirst = (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0);
  return rows.length > CACHE_CAP ? [...rows].sort(newestFirst).slice(0, CACHE_CAP) : rows;
}

export async function setCache(rows) {
  await api.storage.local.set({ [CACHE_KEY]: { rows: capRows(rows), at: Date.now() } });
}

/**
 * Adds rows that were just written to the sheet, so address-bar search finds them at once.
 * A cache that already held the real list stays as fresh as it was (we added exactly what
 * we wrote); an empty one is marked stale, so the popup still reloads the full list.
 */
export async function addToCache(rows) {
  const cache = await getCache();
  const had = Boolean(cache?.rows?.length);
  const ids = new Set(rows.map((row) => row.id));
  const merged = [...rows, ...(cache?.rows ?? []).filter((row) => !ids.has(row.id))];
  await api.storage.local.set({ [CACHE_KEY]: { rows: capRows(merged), at: had ? cache.at : 0 } });
}

/** Counts bookmarks saved by hand; the count never leaves the device. */
export async function countSaves(howMany) {
  const { saveCount, firstUsedAt } = await getSettings();
  await setSettings({ saveCount: saveCount + howMany, firstUsedAt: firstUsedAt || Date.now() });
}

const ECHO_KEY = 'echoSuppress';
const ECHO_TTL_MS = 60_000;

/** Marks URLs whose imminent onCreated echo should be ignored (import-from-sheet). */
export async function suppressEcho(keys) {
  const until = Date.now() + ECHO_TTL_MS;
  const { [ECHO_KEY]: map = {} } = await api.storage.local.get(ECHO_KEY);
  for (const key of keys) map[key] = until;
  await api.storage.local.set({ [ECHO_KEY]: map });
}

/** True (and consumes the entry) if this URL was a just-imported bookmark's echo. */
export async function consumeEcho(key) {
  const { [ECHO_KEY]: map = {} } = await api.storage.local.get(ECHO_KEY);
  const now = Date.now();
  const hit = map[key] && map[key] > now;
  let changed = hit;
  for (const [k, exp] of Object.entries(map)) {
    if (k === key || exp <= now) { delete map[k]; changed = true; }
  }
  if (changed) await api.storage.local.set({ [ECHO_KEY]: map });
  return Boolean(hit);
}

/**
 * Disconnect: forget what this browser knows about the sheet's contents — the cached
 * rows and the already-saved record — but KEEP bookmarks still waiting to upload, so a
 * disconnect can never lose a link. Returns how many are waiting.
 */
export async function clearSyncRecord() {
  const queue = await getQueue();
  await saveSeen(new Set(queue.map((row) => normalizeUrl(row.url))));
  await api.storage.local.remove(CACHE_KEY);
  await api.storage.local.remove(ECHO_KEY);
  return queue.length;
}

export async function resetAll() {
  await api.storage.local.clear();
}

const LOG_KEY = 'errorLog';
const LOG_CAP = 50;

/**
 * On-device error journal: last 50 entries, never transmitted anywhere. Messages are
 * scrubbed of URLs and anything token-shaped so even a copy-pasted diagnostic cannot
 * leak what the user was bookmarking.
 */
export async function logError(context, error) {
  const raw = String(error?.message ?? error ?? 'unknown');
  const message = raw
    .replace(/https?:\/\/\S+/g, '‹url›')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '‹email›')
    .replace(/\bya29\.[\w.-]+/g, '‹token›')
    .replace(/\bBearer\s+\S+/gi, 'Bearer ‹token›')
    .replace(/[`\r\n]+/g, ' ') // no markdown-fence or newline breakout into a copied issue
    .slice(0, 300);
  const { [LOG_KEY]: list = [] } = await api.storage.local.get(LOG_KEY);
  list.push({ at: toStamp(), context, message });
  await api.storage.local.set({ [LOG_KEY]: list.slice(-LOG_CAP) });
}

export async function getErrorLog() {
  const { [LOG_KEY]: list = [] } = await api.storage.local.get(LOG_KEY);
  return list;
}
