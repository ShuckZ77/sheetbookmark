import { api, isSyncable } from '../lib/browser.js';
import { matchesQuery } from '../lib/search.js';
import { normalizeUrl } from '../lib/store.js';
import { canonicalNote, hasTag, joinNote, parseTagInput, splitNote, suggestTags, topTags } from '../lib/tags.js';

const $ = (id) => document.getElementById(id);
const send = (message) => api.runtime.sendMessage(message);

const RENDER_CHUNK = 60;

const state = {
  rows: [], query: '', browser: null, sheetId: '', renderLimit: RENDER_CHUNK,
  tabName: '', activeUrl: '', activeTitle: '', tag: null, savedRow: null, // savedRow: this install's row for the open page, if any
};

const RELATIVE_UNITS = [
  ['year', 365 * 24 * 3600e3],
  ['month', 30 * 24 * 3600e3],
  ['day', 24 * 3600e3],
  ['hour', 3600e3],
  ['minute', 60e3],
];

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' });

function timeAgo(iso) {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';

  const elapsed = then - Date.now();
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(elapsed) >= size) return relativeTime.format(Math.round(elapsed / size), unit);
  }
  return relativeTime.format(Math.round(elapsed / 1000), 'second');
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Keeps monogram tiles inside the navy-to-green family rather than a full rainbow. */
function hueOf(host) {
  let hash = 0;
  for (const character of host) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return 148 + (hash % 62);
}

const busy = (isBusy) => $('mark').classList.toggle('busy', isBusy);

let alreadySaved = false;

/** True while the note or tags on screen differ from what is saved for this page. */
const hasUnsavedEdits = () =>
  Boolean(state.savedRow) && joinNote($('note').value, parseTagInput($('tags').value)) !== canonicalNote(state.savedRow.note);

/**
 * One button, three plain states: "Save this tab" for a new page, a quiet "✓ Saved" for a
 * saved one, and a solid "Save changes" the moment its note or tags are edited — so it is
 * always clear whether there is something left to click.
 */
const saveLabelText = () => {
  if (hasUnsavedEdits()) return 'Save changes';
  if (state.savedRow) return '✓ Saved';
  return alreadySaved ? '✓ Already saved' : 'Save this tab';
};

function paintSaveState() {
  $('save-label').textContent = saveLabelText();
  $('save-tab').classList.toggle('is-saved', alreadySaved && !hasUnsavedEdits());
}

function setPill(text, tone = '') {
  const pill = $('status-pill');
  pill.textContent = text;
  pill.className = `pill ${tone}`.trim();
}

function showNotice(text, actionLabel, onAction) {
  $('notice-text').textContent = text;
  const button = $('notice-action');
  button.textContent = actionLabel;
  button.onclick = onAction;
  $('notice').classList.remove('hidden');
}

function showSignIn() {
  state.authNotice = true;
  setPill('Sign in needed', 'warn');
  showNotice('Your Google session expired.', 'Sign in', authorize);
}

function renderChips() {
  const browsers = [...new Set(state.rows.map((row) => row.browser).filter(Boolean))].sort();
  const chips = $('chips');
  chips.replaceChildren();
  if (browsers.length < 2) return;

  for (const label of ['All', ...browsers]) {
    const value = label === 'All' ? null : label;
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.type = 'button';
    chip.textContent = label;
    chip.setAttribute('aria-pressed', String(state.browser === value));
    chip.onclick = () => {
      state.browser = value;
      render();
    };
    chips.append(chip);
  }
}

function chipButton(label, pressed, onClick) {
  const chip = document.createElement('button');
  chip.className = 'chip';
  chip.type = 'button';
  chip.textContent = label;
  chip.setAttribute('aria-pressed', String(pressed));
  chip.onclick = onClick;
  return chip;
}

/** The most-used tags as one-click filters; clicking the active one clears it. */
function renderTagChips() {
  const tags = topTags(state.rows, 4); // one row of filters must fit the popup
  if (state.tag && !tags.includes(state.tag)) tags.unshift(state.tag);
  $('tag-chips').replaceChildren(
    ...tags.map((tag) =>
      chipButton(`#${tag}`, state.tag === tag, () => {
        state.tag = state.tag === tag ? null : tag;
        state.renderLimit = RENDER_CHUNK;
        render();
      }),
    ),
  );
}

/** Tags used before, offered under the tag box; a click adds one. */
function renderTagSuggest() {
  const typed = parseTagInput($('tags').value);
  // For a page not saved yet, tags that fit THIS page come first: ones you used on the same
  // site, your tags that its title mentions, then the site's usual tag and name. When there
  // are any, the row shows without having to click into the tag box.
  const smart = alreadySaved ? [] : suggestTags({ url: state.activeUrl, title: state.activeTitle, rows: state.rows });
  const fresh = smart.filter((tag) => !typed.includes(tag));
  $('tag-group').classList.toggle('has-smart', fresh.length > 0);
  const offers = [...new Set([...fresh, ...topTags(state.rows, 12)])].filter((tag) => !typed.includes(tag)).slice(0, 5);
  $('tag-suggest').replaceChildren(
    ...offers.map((tag) =>
      Object.assign(
        chipButton(`+ ${tag}`, false, () => {
          $('tags').value = [...parseTagInput($('tags').value), tag].join(' ');
          renderTagSuggest();
          paintSaveState();
          $('tags').focus(); // suggestions show only while the tag box is in use
        }),
        { onmousedown: (event) => event.preventDefault() }, // keep the focus in the tag box
      ),
    ),
  );
}

/** The single note that gets stored: the note text, then the tags as #words. */
const composedNote = () => joinNote($('note').value, parseTagInput($('tags').value));

function fillNoteBoxes(note) {
  const { text, tags } = splitNote(note);
  $('note').value = text;
  $('tags').value = tags.join(' ');
  renderTagSuggest();
}

function matches(row) {
  if (state.browser && row.browser !== state.browser) return false;
  if (state.tag && !hasTag(row.note, state.tag)) return false;
  return matchesQuery(row, state.query);
}

let openEditor = null; // exactly one note editor exists at a time, whatever the list size

function closeEditor() {
  openEditor?.remove();
  openEditor = null;
}

function editNote(item, row, noteButton) {
  if (openEditor?.parentElement === item) return closeEditor();
  closeEditor();

  const editor = document.createElement('div');
  editor.className = 'note-editor';

  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 500;
  input.placeholder = 'Add a note…';
  input.value = row.note ?? '';

  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn-primary note-save';
  save.textContent = 'Save';

  const commit = async () => {
    if (save.disabled) return;
    save.disabled = true;
    const result = await send({ type: 'setNote', tab: row.tab, id: row.id, note: input.value });
    if (result?.ok) {
      row.note = result.note;
      noteButton.classList.toggle('has-note', Boolean(result.note));
      noteButton.title = result.note ? `Note: ${result.note}` : 'Add a note';
      closeEditor();
    } else {
      save.disabled = false;
      // Keep what the user typed; just tell them why it didn't save.
      setPill('Note not saved', 'warn');
      input.title = result?.error ?? 'Could not save note';
    }
  };

  save.onclick = commit;
  input.onkeydown = (event) => {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') closeEditor();
  };

  editor.append(input, save);
  item.append(editor);
  openEditor = editor;
  input.focus();
}

const SVG = 'http://www.w3.org/2000/svg';

/** A drawn pencil: the ✎ character turns into a colour emoji on Windows. */
function pencilIcon() {
  const icon = document.createElementNS(SVG, 'svg');
  for (const [name, value] of [
    ['viewBox', '0 0 16 16'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.6'],
    ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true'],
  ]) icon.setAttribute(name, value);
  for (const d of ['M3 13h2.5L13 5.5 10.5 3 3 10.5z', 'M9 4.5l2.5 2.5']) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    icon.append(path);
  }
  return icon;
}

function buildRow(row, index) {
  const host = hostOf(row.url);

  const item = document.createElement('li');
  item.className = 'row';
  item.style.setProperty('--i', String(Math.min(index, 6)));

  const line = document.createElement('div');
  line.className = 'row-line';

  const button = document.createElement('button');
  button.className = 'row-btn';
  button.type = 'button';
  // Rows come from the sheet, which a collaborator could edit; never open anything
  // that is not plain http(s) — javascript:/data: URLs stop here.
  button.onclick = () => {
    if (isSyncable(row.url)) api.tabs.create({ url: row.url });
  };

  const monogram = document.createElement('span');
  monogram.className = 'mono';
  monogram.style.setProperty('--hue', String(hueOf(host)));
  monogram.textContent = (host.match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase();

  const title = document.createElement('span');
  title.className = 'row-title';
  title.textContent = row.title || row.url;

  const meta = document.createElement('span');
  meta.className = 'row-meta';
  const hostSpan = document.createElement('span');
  hostSpan.className = 'host';
  hostSpan.textContent = host;
  meta.append(hostSpan);

  // A note is worth more in the list than the profile name; show it when there is one.
  const noteText = splitNote(row.note).text;
  for (const [text, className] of [
    [noteText || row.profile, noteText ? 'note' : 'who'],
    [timeAgo(row.timestamp), 'when'],
  ]) {
    if (!text) continue;
    const dot = document.createElement('span');
    dot.className = 'dim';
    dot.textContent = '·';
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    meta.append(dot, span);
  }

  const body = document.createElement('span');
  body.className = 'row-body';
  body.append(title, meta);
  button.append(monogram, body);

  const noteButton = document.createElement('button');
  noteButton.className = `note-btn${row.note ? ' has-note' : ''}`;
  noteButton.type = 'button';
  noteButton.title = row.note ? `Note: ${row.note}` : 'Add a note';
  noteButton.setAttribute('aria-label', row.note ? 'Edit note' : 'Add a note');
  noteButton.append(pencilIcon());
  noteButton.onclick = () => editNote(item, row, noteButton);

  line.append(button, noteButton);
  item.append(line);
  return item;
}

/** Fires only when the list bottom scrolls into view; renders the next chunk. */
const moreObserver = new IntersectionObserver((entries) => {
  if (entries.some((entry) => entry.isIntersecting)) {
    state.renderLimit += RENDER_CHUNK;
    render();
  }
});

function render() {
  closeEditor();
  moreObserver.disconnect();

  const visible = state.rows.filter(matches);
  renderChips();
  renderTagChips();
  renderTagSuggest();

  const shown = visible.slice(0, state.renderLimit).map(buildRow);
  $('list').replaceChildren(...shown);
  if (visible.length > state.renderLimit && shown.length) moreObserver.observe(shown[shown.length - 1]);
  $('empty').textContent =
    state.query || state.tag || state.browser
      ? 'Nothing matches. Try a shorter word.'
      : 'No links yet. Click “Save this tab” to add your first one.';
  $('empty').classList.toggle('hidden', visible.length > 0);

  const total = state.rows.length;
  $('count').textContent = visible.length === total ? `${total} saved` : `${visible.length} of ${total}`;
}

/** Grey placeholder rows with a slow moving band, shown only when loading takes a moment. */
function showSkeleton() {
  if (state.rows.length) return;
  const rows = Array.from({ length: 4 }, () => {
    const row = document.createElement('li');
    row.className = 'skel';
    row.append(document.createElement('i'), document.createElement('b'));
    return row;
  });
  $('list')?.replaceChildren(...rows);
}

let firstLoad = true;

async function loadRows({ force = false } = {}) {
  busy(true);
  const skeleton = setTimeout(showSkeleton, 300);
  try {
    const result = await send({ type: 'listRows', force });
    clearTimeout(skeleton);
    if (result?.ok) {
      // Rows rise into place once, when the popup opens — not on every keystroke after.
      if (firstLoad) {
        firstLoad = false;
        $('list').classList.add('is-first');
        setTimeout(() => $('list')?.classList.remove('is-first'), 600);
      }
      state.rows = result.rows.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
      render();
      applySavedRow();
      // Access evidently works, so a warning left over from an earlier failure is stale.
      if (state.authNotice) {
        state.authNotice = false;
        $('notice').classList.add('hidden');
        setPill('Up to date', 'ok');
      }
      if (result.sheetTrashed) {
        showNotice(
          'Your bookmark sheet is in Google Drive’s trash. Restore it there, or Google deletes it after 30 days.',
          'Open trash',
          () => api.tabs.create({ url: 'https://drive.google.com/drive/trash' }),
        );
      }
    } else if (result?.needsAuth) {
      showSignIn();
    } else if (result && !result.ok) {
      setPill('Offline', 'warn');
      if (!state.rows.length) $('list').replaceChildren(); // never leave the placeholders up
      $('empty').textContent = result.error || 'Could not load bookmarks.';
      $('empty').classList.remove('hidden');
    }
  } catch {
    setPill('Error', 'warn');
  } finally {
    clearTimeout(skeleton);
    busy(false);
  }
}

async function authorize() {
  const button = $('notice-action');
  button.disabled = true;
  busy(true);
  try {
    const result = await send({ type: 'authorize' });
    if (!result?.ok) {
      $('notice-text').textContent = result?.error ?? 'Sign-in did not complete.';
      return;
    }
    $('notice').classList.add('hidden');
    setPill('Up to date', 'ok');
    await loadRows({ force: true });
  } finally {
    button.disabled = false;
    busy(false);
  }
}

/**
 * Reads ONLY what the note needs to pre-fill: the page's own meta description and any
 * text the user has selected. Deliberately never touches page body content — no
 * innerText, no scraping. Runs when the popup opens on a savable page (activeTab grants
 * the access); privileged pages simply refuse injection and the note starts empty.
 */
let pageDetails = {};
async function readPageDetails(tabId) {
  try {
    const [injection] = await api.scripting.executeScript({
      target: { tabId },
      func: () => {
        const meta = (selector) => document.querySelector(selector)?.content || '';
        return {
          description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
          selection: (window.getSelection?.().toString() || '').trim(),
        };
      },
    });
    return injection?.result ?? {};
  } catch {
    return {}; // browser-internal pages refuse injection
  }
}

const prefillFromPage = () => ((pageDetails.selection || pageDetails.description) ?? '').trim().slice(0, 500);

/**
 * On a page this install already saved, the note box shows the SAVED note and the button
 * updates it — never a silent overwrite with the auto-filled description. If the row
 * cannot be found (hand-added, list unavailable) the old "Already saved" path remains.
 */
function applySavedRow() {
  if (!alreadySaved || !state.activeUrl) return;
  const key = normalizeUrl(state.activeUrl);
  state.savedRow =
    state.rows.find((row) => row.id && row.tab === state.tabName && row.url && normalizeUrl(row.url) === key) ?? null;
  if (!$('note').value && !$('tags').value) {
    if (state.savedRow) fillNoteBoxes(state.savedRow.note);
    else $('note').value = prefillFromPage();
  }
  paintSaveState();
}

async function updateSavedNote(label) {
  const note = composedNote();
  if (note === canonicalNote(state.savedRow.note)) {
    label.textContent = '✓ Already saved';
    return;
  }
  const result = await send({ type: 'setNote', tab: state.savedRow.tab, id: state.savedRow.id, note });
  if (result?.ok) {
    state.savedRow.note = result.note;
    label.textContent = 'Changes saved ✓';
    $('save-tab').classList.add('is-done', 'is-new-save'); // the same sheen as a new save
    render();
  } else if (result?.needsAuth) {
    label.textContent = 'Sign in needed';
    showSignIn();
  } else {
    label.textContent = 'Note not saved';
    $('note').title = result?.error ?? 'Could not save note';
  }
}

async function saveActiveTab() {
  const button = $('save-tab');
  const label = $('save-label');
  button.disabled = true;
  busy(true);

  try {
    if (state.savedRow) return await updateSavedNote(label);

    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) {
      label.textContent = 'No tab to save';
      return;
    }

    const result = await send({
      type: 'saveTab',
      tab: {
        title: tab.title ?? '',
        url: tab.url,
        note: composedNote(),
      },
    });
    if (result?.ok) {
      label.textContent = result.deduped ? 'Already saved' : result.queued ? 'Saved — will upload' : 'Saved ✓';
      const isNew = !result.deduped;
      button.classList.add('pop', 'is-done'); // success is shown at full strength, not greyed
      if (isNew) button.classList.add('is-new-save'); // one sheen, once, for a new link
      setTimeout(() => button.classList.remove('pop'), 400);
      alreadySaved = true;
      // The row we just wrote goes straight on top — no network round-trip needed —
      // and lands with a green wash, so you can see where it went.
      if (result.row) {
        state.rows.unshift(result.row);
        render();
        if (isNew) $('list').children[0]?.classList.add('is-new');
      }
      if (result.queued) setPill('1 pending', 'warn');
      // The page is now saved: further clicks edit this row's note, so keep it in the box.
      state.savedRow = result.row?.id ? result.row : null;
      fillNoteBoxes(state.savedRow?.note ?? '');
    } else if (result?.needsAuth) {
      label.textContent = 'Sign in needed';
      showSignIn();
    } else {
      label.textContent = result?.error === 'unsupported' ? 'Not a savable page' : 'Could not save';
    }
  } finally {
    busy(false);
    setTimeout(() => {
      paintSaveState();
      button.classList.remove('is-done', 'is-new-save');
      button.disabled = false;
    }, 1500);
  }
}

const SAVE_ALL_LABEL = 'Save all open tabs';

/**
 * Saves every tab in this window. Reading other tabs' addresses needs a permission, which
 * is asked for here, on the click, and never at install. In Firefox the permission prompt
 * closes the popup, so the first click grants and the second one saves.
 */
async function saveAllTabs() {
  const button = $('save-all');
  try {
    // Firefox accepts a permission request only as the first thing a click does: any wait
    // before it (even checking whether it is already granted) makes Firefox refuse. Asking
    // again when it is already granted simply answers yes, with no prompt.
    const wanted = { permissions: ['tabs'] };
    // Firefox asks, in the same question, for consent to send those addresses to the sheet
    // (Mozilla calls it "browsing activity"). Other browsers do not know this key.
    if (typeof api.runtime.getBrowserInfo === 'function') wanted.data_collection = ['browsingActivity'];
    const allowed = await api.permissions.request(wanted).catch(() => false);
    button.disabled = true;
    busy(true);
    if (!allowed) {
      button.textContent = 'Not allowed to read this window’s tabs';
      return;
    }
    const tabs = await api.tabs.query({ currentWindow: true });
    const result = await send({ type: 'saveTabs', tabs: tabs.map(({ title, url }) => ({ title, url })) });
    if (result?.ok) {
      const { added = 0, skipped = 0, rows = [] } = result;
      state.rows.unshift(...rows);
      render();
      const already = skipped ? ` · ${skipped} already saved` : '';
      button.textContent = added ? `Saved ${added} tab${added === 1 ? '' : 's'}${already}` : 'Every tab is already saved';
      if (result.queued) setPill(`${added} pending`, 'warn');
    } else if (result?.needsAuth) {
      button.textContent = 'Sign in needed';
      showSignIn();
    } else {
      button.textContent = 'Could not save the tabs';
    }
  } finally {
    busy(false);
    setTimeout(() => {
      button.textContent = SAVE_ALL_LABEL;
      button.disabled = false;
    }, 2500);
  }
}

/**
 * On open: the button tells the truth (already-saved pages say so), and the note field
 * is pre-filled so saving with a note is one glance and one click.
 */
async function showActiveTabState() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  $('save-sub').textContent = tab?.title ?? '';
  if (!tab?.url) return;
  state.activeUrl = tab.url;
  state.activeTitle = tab.title ?? '';

  const [saved, page] = await Promise.all([send({ type: 'isSaved', url: tab.url }), readPageDetails(tab.id)]);
  alreadySaved = Boolean(saved?.saved);
  paintSaveState();
  pageDetails = page;
  if (!alreadySaved && !$('note').value) $('note').value = prefillFromPage();
}

async function init() {
  // The refresh control is a full sync: push anything pending, then re-read every tab.
  $('refresh').onclick = async () => {
    busy(true);
    try {
      await send({ type: 'syncNow' });
    } finally {
      busy(false);
    }
    await loadRows({ force: true });
  };
  $('open-options').onclick = () => api.runtime.openOptionsPage();
  $('save-tab').onclick = saveActiveTab;
  $('save-all').onclick = saveAllTabs;
  $('search').oninput = (event) => {
    state.query = event.target.value.trim().toLowerCase();
    state.renderLimit = RENDER_CHUNK;
    render();
  };

  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !event.target.closest('input, textarea')) {
      event.preventDefault();
      $('search').focus();
    }
  });

  const status = await send({ type: 'status' });
  state.sheetId = status?.sheetId ?? '';
  state.tabName = status?.tabName ?? '';
  $('open-sheet').onclick = () => {
    if (state.sheetId) api.tabs.create({ url: `https://docs.google.com/spreadsheets/d/${state.sheetId}` });
  };

  if (!status?.connected) {
    setPill('Not set up');
    $('open-sheet').classList.add('hidden');
    showNotice('Connect Google Sheets to start saving bookmarks.', 'Open setup', () => api.runtime.openOptionsPage());
    return;
  }

  $('note').oninput = paintSaveState;
  $('tags').oninput = () => {
    renderTagSuggest();
    paintSaveState();
  };
  for (const id of ['note', 'tags']) {
    $(id).onkeydown = (event) => {
      if (event.key === 'Enter') saveActiveTab();
    };
  }

  if (status.askReview) {
    const stores = {
      Firefox: 'https://addons.mozilla.org/firefox/addon/sheetbookmark/reviews/',
      Edge: 'https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc',
    };
    const chrome = 'https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh/reviews';
    const done = () => {
      $('review').classList.add('hidden');
      send({ type: 'dismissReview' }); // asked once, whatever the answer
    };
    $('review-rate').onclick = () => {
      api.tabs.create({ url: stores[status.browser] ?? chrome });
      done();
    };
    $('review-no').onclick = done;
    $('review').classList.remove('hidden');
  }

  $('profile-label').textContent = status.profile;
  $('main').classList.remove('hidden');

  if (status.needsAuth) {
    showSignIn();
  } else {
    setPill(status.queued ? `${status.queued} pending` : 'Up to date', status.queued ? '' : 'ok');
  }

  await Promise.all([showActiveTabState(), loadRows()]);
  applySavedRow();
  renderTagSuggest(); // now that both the page and the saved links are known
}

init();
