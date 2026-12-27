/**
 * Drives background.js through a fake extension API and a fake Sheets/Drive endpoint, so
 * queueing, dedupe, per-tab writes, sync modes, the flush mutex, sheet reuse and both
 * import directions are exercised without a browser.
 */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const TREE = [
  {
    title: '',
    children: [
      {
        title: 'Bookmarks Bar',
        children: [
          { title: 'Alpha', url: 'https://alpha.example/', dateAdded: 1700000000000 },
          { title: 'Reading', children: [{ title: 'Beta', url: 'https://beta.example/x', dateAdded: 1700000001000 }] },
          { title: 'Nope', url: 'javascript:void 0' },
        ],
      },
    ],
  },
];

function makeArea() {
  const data = new Map();
  return {
    async get(keys) {
      // Real chrome.storage returns a fresh deserialized copy each call — never a shared
      // reference. Cloning here keeps the mock honest (a caller can't mutate stored state).
      const clone = (v) => structuredClone(v);
      if (keys == null) return Object.fromEntries([...data].map(([k, v]) => [k, clone(v)]));
      const wanted = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(wanted.filter((key) => data.has(key)).map((key) => [key, clone(data.get(key))]));
    },
    async set(patch) {
      for (const [key, value] of Object.entries(patch)) data.set(key, structuredClone(value));
    },
    async remove(key) {
      data.delete(key);
    },
    async clear() {
      data.clear();
    },
  };
}

const listeners = {};
const omni = { fallback: null, opened: [] };
const menus = [];
const badges = [];
let activeTab = { title: 'Active page', url: 'https://active.example/' };
const alarms = {};
let createdBookmarks = [];
let bookmarkSearchResults = [];

const chrome = {
  storage: { local: makeArea(), session: makeArea() },
  runtime: {
    onMessage: { addListener: (fn) => (listeners.message = fn) },
    onStartup: { addListener: () => {} },
    onInstalled: { addListener: (fn) => (listeners.installed = fn) },
    openOptionsPage: async () => {},
    getPlatformInfo: async () => ({ os: 'mac' }),
  },
  bookmarks: {
    onCreated: { addListener: (fn) => (listeners.created = fn) },
    getTree: async () => TREE,
    get: async () => [],
    search: async () => bookmarkSearchResults,
    create: async (node) => {
      createdBookmarks.push(node);
      return { id: `bm${createdBookmarks.length}` };
    },
  },
  alarms: {
    create: (name, opts) => (alarms[name] = opts),
    clear: async (name) => delete alarms[name],
    onAlarm: { addListener: (fn) => (listeners.alarm = fn) },
  },
  action: { setBadgeText: async ({ text }) => badges.push(text), setBadgeBackgroundColor: async () => {} },
  contextMenus: {
    removeAll: async () => (menus.length = 0),
    create: (item) => menus.push(item),
    onClicked: { addListener: (fn) => (listeners.menu = fn) },
  },
  commands: { onCommand: { addListener: (fn) => (listeners.command = fn) } },
  omnibox: {
    setDefaultSuggestion: (suggestion) => (omni.fallback = suggestion),
    onInputChanged: { addListener: (fn) => (listeners.omniChanged = fn) },
    onInputEntered: { addListener: (fn) => (listeners.omniEntered = fn) },
  },
  tabs: {
    query: async () => [activeTab],
    update: async (change) => omni.opened.push({ how: 'current', ...change }),
    create: async (tab) => omni.opened.push({ how: 'new', ...tab }),
  },
  identity: {
    getRedirectURL: () => 'https://ext.chromiumapp.org/',
    launchWebAuthFlow: async ({ url }) => {
      const state = new URL(url).searchParams.get('state');
      const scope = encodeURIComponent('https://www.googleapis.com/auth/drive.file');
      return `https://ext.chromiumapp.org/#access_token=fresh&expires_in=3600&scope=${scope}&state=${state}`;
    },
  },
};

globalThis.chrome = chrome;
// The OAuth client id is baked at build time; inject one so getToken doesn't short-circuit.
globalThis.__BOOKMARK_CLIENT_ID__ = 'test-client.apps.googleusercontent.com';
await import('../src/background.js');
const { toStamp, setCache, getCache } = await import('../src/lib/store.js');
const { searchRows } = await import('../src/lib/search.js');

const HEADER_ORDER = ['timestamp', 'id', 'folder', 'browser', 'profile', 'os', 'source', 'title', 'url', 'note'];
const COLUMN = Object.fromEntries(HEADER_ORDER.map((name, index) => [name, index]));
/** Builds a positional sheet row from named fields — survives any future column reorder. */
const rowValues = (row) => HEADER_ORDER.map((name) => row[name] ?? '');
const HEADER = HEADER_ORDER;

/** Router state, reset per test. */
let appended = [];
let requests = [];
let nextStatus = () => 200;
let driveFiles = [];
let sheetTabs = [{ sheetId: 7, title: 'Test' }];
let tabValues = {}; // tab title → array of row value-arrays
let oldHeader = null; // set to simulate a tab created by an older schema
let driveTrashed = false;
let tabHeaders = {}; // tab title → its header row, when it differs from the standard one
let errorBody = null; // custom error payload for >=400 replies
let throwNetwork = 0; // first N fetches reject like offline

function installFetch() {
  appended = [];
  requests = [];
  nextStatus = () => 200;
  driveFiles = [];
  sheetTabs = [{ sheetId: 7, title: 'Test' }];
  tabValues = {};
  oldHeader = null;
  tabHeaders = {};
  driveTrashed = false;
  errorBody = null;
  throwNetwork = 0;
  createdBookmarks = [];
  bookmarkSearchResults = [];
  omni.opened = [];
  badges.length = 0;
  activeTab = { title: 'Active page', url: 'https://active.example/' };

  globalThis.fetch = async (url, init = {}) => {
    if (throwNetwork > 0) { throwNetwork -= 1; throw new TypeError('Failed to fetch'); }
    const method = init.method ?? 'GET';
    const status = nextStatus(url, requests.length);
    requests.push({ url, method, auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : undefined });

    await new Promise((resolve) => setTimeout(resolve, 8)); // let callers interleave

    const reply = (body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (status >= 400) return reply(errorBody ?? { error: { message: 'nope' } });

    const bare = url.split('?')[0];

    if (url.includes('/drive/v3/files?')) return reply({ files: driveFiles });
    if (url.includes('/drive/v3/files/')) return reply({ id: 'any', trashed: url.includes('fields=id,trashed') && driveTrashed });

    // The router is stateful like the real API: created tabs appear in later listTabs calls.
    if (method === 'POST' && /\/v4\/spreadsheets$/.test(bare)) {
      const body = JSON.parse(init.body);
      const title = body.sheets?.[0]?.properties?.title ?? 'Sheet1';
      sheetTabs = [{ sheetId: 99, title }];
      return reply({ spreadsheetId: 'NEW', sheets: [{ properties: { sheetId: 99, title } }] });
    }
    if (url.includes(':batchUpdate')) {
      const body = JSON.parse(init.body);
      const rename = body.requests?.[0]?.updateSheetProperties?.properties;
      if (rename) {
        const old = sheetTabs.find((tab) => tab.sheetId === rename.sheetId)?.title;
        sheetTabs = sheetTabs.map((tab) => (tab.sheetId === rename.sheetId ? { ...tab, title: rename.title } : tab));
        if (old && tabValues[old]) { tabValues[rename.title] = tabValues[old]; delete tabValues[old]; }
        return reply({});
      }
      const title = body.requests?.[0]?.addSheet?.properties?.title ?? 'Added';
      sheetTabs = [...sheetTabs, { sheetId: 55, title }];
      return reply({ replies: [{ addSheet: { properties: { sheetId: 55, title } } }] });
    }
    if (url.includes('fields=sheets.properties')) {
      return reply({ sheets: sheetTabs.map((tab) => ({ properties: tab })) });
    }
    const headerOf = (title) => tabHeaders[title] ?? oldHeader ?? HEADER;
    const sheetOf = (title) => (headerOf(title).length ? [headerOf(title), ...(tabValues[title] ?? [])] : (tabValues[title] ?? []));
    const titleIn = (pattern) => decodeURIComponent(bare).match(pattern)?.[1] ?? '';
    if (url.includes('values:batchGet')) {
      return reply({ valueRanges: sheetTabs.map((tab) => ({ values: sheetOf(tab.title) })) });
    }
    if (/!1%3A1$/.test(bare)) return reply({ values: [headerOf(titleIn(/values\/'(.+)'!1:1$/))] });
    if (method === 'PUT' && /!A1$/.test(bare)) {
      tabHeaders[titleIn(/values\/'(.+)'!A1$/)] = JSON.parse(init.body).values[0];
      return reply({});
    }
    if (url.includes(':append')) {
      const vals = JSON.parse(init.body).values;
      appended.push(...vals);
      const title = decodeURIComponent(url).match(/values\/'(.+)'!A:/)?.[1];
      if (title) tabValues[title] = [...(tabValues[title] ?? []), ...vals];
      return reply({});
    }
    if (/!A1%3AZZ$/.test(bare)) return reply({ values: sheetOf(titleIn(/values\/'(.+)'!A1:ZZ$/)) });
    const idColumn = decodeURIComponent(bare).match(/values\/'(.+)'!([A-Z]+)2:\2$/);
    if (idColumn) {
      const at = idColumn[2].charCodeAt(0) - 65;
      return reply({ values: (tabValues[idColumn[1]] ?? []).map((row) => [row[at]]) });
    }
    return reply({});
  };
}

const send = (message) =>
  new Promise((resolve, reject) => {
    const keepOpen = listeners.message(message, {}, resolve);
    if (keepOpen !== true) reject(new Error('listener closed the channel'));
  });

beforeEach(async () => {
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
  await chrome.storage.local.set({
    sheetId: 'SHEET',
    tabId: 7,
    tabName: 'Test',
    profileLabel: 'Test',
    syncMode: 'instant',
  });
  await chrome.storage.session.set({ accessToken: { token: 'good', expiresAt: Date.now() + 3600e3 } });
  installFetch();
});

const urlsOf = () => appended.map((row) => row[COLUMN.url]);
const idsOf = () => appended.map((row) => row[COLUMN.id]);
const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const fromValues = (vals) => Object.fromEntries(HEADER_ORDER.map((k, i) => [k, vals[i] ?? '']));
const store_setCache = async (rows) => chrome.storage.local.set({ rowCache: { rows, at: Date.now() } });

// --- Capture and flush ------------------------------------------------------

test('saveTab appends one fully-populated row into this install’s own tab', async () => {
  const result = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });

  assert.equal(result.ok, true);
  assert.equal(appended.length, 1);

  const appendCall = requests.find((request) => request.url.includes(':append'));
  assert.ok(decodeURIComponent(appendCall.url).includes("'Test'!A:J"), 'row must land in the install’s own tab');

  const [row] = appended;
  assert.equal(row[COLUMN.url], 'https://alpha.example/');
  assert.equal(row[COLUMN.profile], 'Test');
  assert.equal(row[COLUMN.os], 'macOS');
  assert.equal(row[COLUMN.source], 'toolbar');
  assert.ok(!Number.isNaN(Date.parse(row[COLUMN.timestamp])));
  assert.match(row[COLUMN.id], /^[0-9a-f-]{36}$/);
});

test('saveTab refuses a page that is not http(s)', async () => {
  const result = await send({ type: 'saveTab', tab: { title: 'x', url: 'chrome://bookmarks' } });
  assert.deepEqual(result, { ok: false, error: 'unsupported' });
  assert.equal(appended.length, 0);
});

test('the same page under a tracking parameter is only written once', async () => {
  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/post' } });
  // Reflect reality in the mock sheet: the row now exists in this install's tab.
  tabValues.Test = [rowValues({ timestamp: 't', title: 'Alpha', browser: 'Chrome', profile: 'Test', os: 'mac', source: 'toolbar', url: 'https://alpha.example/post' })];
  const second = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://www.alpha.example/post?utm_source=x' } });

  assert.equal(second.deduped, true);
  assert.equal(appended.length, 1);
});

test('deleting a row from the sheet makes the page saveable again (the user repro)', async () => {
  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.equal(appended.length, 1);

  // User deletes the row in the Sheets UI: the own tab no longer contains the URL.
  tabValues.Test = [];

  const again = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.equal(again.deduped, undefined, 'must not refuse a page whose row is gone');
  assert.equal(appended.length, 2, 'the re-save writes a fresh row');
});

test('a Ctrl+D re-bookmark also heals after sheet-side deletion', async () => {
  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  tabValues.Test = [];

  await listeners.created('x', { title: 'Alpha', url: 'https://alpha.example/', parentId: '1' });
  await settle(30);

  const { queue } = await chrome.storage.local.get('queue');
  assert.equal(queue.length, 1, 'the native capture is queued instead of refused');
});

test('when the verify read fails, the cache is trusted and nothing duplicates', async () => {
  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  tabValues.Test = [];
  nextStatus = (url) => (url.includes('A1%3AZZ') ? 500 : 200); // sheet read breaks

  const again = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.equal(again.deduped, true, 'offline fallback refuses rather than risking duplicates');
  assert.equal(appended.length, 1);
});

test('a refresh rebuilds the seen-set from the sheet plus the queue', async () => {
  await chrome.storage.local.set({
    seenUrls: ['https://gone.example', 'https://kept.example', 'https://queued.example'],
    queue: [queuedRow('queued')],
    syncMode: 'manual',
  });
  tabValues.Test = [rowValues({ timestamp: 't', title: 'Kept', browser: 'Chrome', profile: 'Test', os: 'mac', source: 'toolbar', url: 'https://kept.example/' })];

  await send({ type: 'listRows', force: true });

  const { seenUrls } = await chrome.storage.local.get('seenUrls');
  const seen = new Set(seenUrls);
  assert.ok(!seen.has('https://gone.example'), 'deleted row un-learned');
  assert.ok(seen.has('https://kept.example'), 'live row kept');
  assert.ok(seen.has('https://queued.example'), 'queued row survives — it is not in the sheet yet');
});

test('a renamed own tab is followed by id, not recreated', async () => {
  sheetTabs = [{ sheetId: 7, title: 'My Renamed Tab' }];

  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });

  const appendCall = requests.find((request) => request.url.includes(':append'));
  assert.ok(decodeURIComponent(appendCall.url).includes("'My Renamed Tab'!A:J"));
  assert.ok(!requests.some((request) => request.body?.requests?.[0]?.addSheet), 'no new tab was created');

  const { tabName } = await chrome.storage.local.get('tabName');
  assert.equal(tabName, 'My Renamed Tab', 'the stored display name follows the rename');
});

test('a deleted own tab is recreated rather than lost', async () => {
  sheetTabs = [{ sheetId: 1, title: 'Somebody Else' }]; // our tabId 7 is gone

  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });

  const addSheet = requests.find((request) => request.body?.requests?.[0]?.addSheet);
  assert.equal(addSheet.body.requests[0].addSheet.properties.title, 'Test');

  const { tabId } = await chrome.storage.local.get('tabId');
  assert.equal(tabId, 55, 'the new tab id replaces the dead one');
  assert.equal(appended.length, 1);
});

// --- Flush concurrency ------------------------------------------------------

const queuedRow = (name) => ({
  timestamp: '2026-01-01T00:00:00.000Z',
  browser: 'Chrome',
  profile: 'Test',
  os: 'macOS',
  title: name.toUpperCase(),
  url: `https://${name}.example/`,
  description: '',
  folder: '',
  source: 'native',
  id: `id-${name}`,
});

test('two flushes entering in the same tick never append a row twice', async () => {
  await chrome.storage.local.set({ queue: [queuedRow('a'), queuedRow('b')] });

  listeners.alarm({ name: 'sync' });
  listeners.alarm({ name: 'sync' });
  await settle(80);

  assert.deepEqual(idsOf().sort(), ['id-a', 'id-b'], 'a queued row was appended more than once');
  const { queue } = await chrome.storage.local.get('queue');
  assert.equal(queue.length, 0, 'the queue should be drained');
});

test('a save racing an alarm flush appends each bookmark exactly once', async () => {
  await Promise.all([
    send({ type: 'saveTab', tab: { title: 'A', url: 'https://a.example/' } }),
    send({ type: 'saveTab', tab: { title: 'B', url: 'https://b.example/' } }),
  ]);
  await send({ type: 'saveTab', tab: { title: 'C', url: 'https://c.example/' } });

  const ids = idsOf();
  assert.equal(new Set(ids).size, ids.length, 'a row was appended more than once');
  assert.deepEqual(urlsOf().sort(), ['https://a.example/', 'https://b.example/', 'https://c.example/']);
});

// --- Connect: create, reuse, choose ----------------------------------------

test('connect with no existing sheet creates one with this install’s tab and imports the tree', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null, tabName: '' });
  driveFiles = [];

  const result = await send({ type: 'connect' });

  assert.equal(result.ok, true);
  assert.equal(result.sheetId, 'NEW');
  assert.equal(result.tabName, 'Test', 'tab named after the profile label');
  assert.equal(result.imported, 2);

  const stored = await chrome.storage.local.get(['sheetId', 'tabId', 'importDone']);
  assert.equal(stored.sheetId, 'NEW');
  assert.equal(stored.tabId, 99, 'tab id captured from the create response');
  assert.equal(stored.importDone, true);

  assert.deepEqual(urlsOf().sort(), ['https://alpha.example/', 'https://beta.example/x']);
  const alpha = appended.find((row) => row[COLUMN.url] === 'https://alpha.example/');
  assert.equal(alpha[COLUMN.folder], 'Bookmarks Bar');
  assert.equal(alpha[COLUMN.source], 'import');
  assert.equal(alpha[COLUMN.timestamp], toStamp(1700000000000));
});

test('connect reuses the app’s sheet even after the user renamed it', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null });
  driveFiles = [{ id: 'EXIST', name: 'My Personal Bookmarks (renamed)' }];

  const result = await send({ type: 'connect', tabChoice: 'mine' });

  assert.equal(result.sheetId, 'EXIST', 'ownership, not the name, decides reuse');
  const created = requests.some((r) => r.method === 'POST' && /\/v4\/spreadsheets$/.test(r.url.split('?')[0]));
  assert.equal(created, false, 'no duplicate sheet was created');
});

test('connect with several candidate sheets asks the user instead of guessing', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null });
  driveFiles = [
    { id: 'A', name: 'SheetBookmark' },
    { id: 'B', name: 'Bookmark Sync (restored)' },
  ];

  const result = await send({ type: 'connect' });

  assert.equal(result.needsChoice, true);
  assert.equal(result.choices.length, 2);
  const { sheetId } = await chrome.storage.local.get('sheetId');
  assert.equal(sheetId, '', 'nothing is committed until the user picks');
});

test('connect honours the user’s sheet choice', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null });

  const result = await send({ type: 'connect', choice: 'PICKED', tabChoice: 'mine' });

  assert.equal(result.ok, true);
  const { sheetId } = await chrome.storage.local.get('sheetId');
  assert.equal(sheetId, 'PICKED');
});

test('a second connect does not re-import the tree', async () => {
  await chrome.storage.local.set({ importDone: true });

  const result = await send({ type: 'connect' });

  assert.equal(result.imported, 0);
  assert.equal(appended.length, 0);
});

// --- Sync modes -------------------------------------------------------------

test('manual mode queues native bookmarks and Sync now drains them', async () => {
  await chrome.storage.local.set({ syncMode: 'manual' });

  await listeners.created('x', { title: 'Gamma', url: 'https://gamma.example/', parentId: '1' });
  await settle(20);
  assert.equal(appended.length, 0, 'nothing must sync on its own in manual mode');

  const { queue } = await chrome.storage.local.get('queue');
  assert.equal(queue.length, 1);

  const result = await send({ type: 'syncNow' });
  assert.equal(result.written, 1);
  assert.equal(urlsOf()[0], 'https://gamma.example/');

  const { lastSyncAt } = await chrome.storage.local.get('lastSyncAt');
  assert.ok(lastSyncAt > 0);
});

test('the toolbar button writes immediately even in manual mode', async () => {
  await chrome.storage.local.set({ syncMode: 'manual' });

  const result = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.equal(result.ok, true);
  assert.equal(appended.length, 1, 'an explicit click is an explicit sync');
});

test('setSync reconfigures the alarm', async () => {
  await send({ type: 'setSync', syncMode: '15' });
  assert.equal(alarms.sync.periodInMinutes, 15);

  await send({ type: 'setSync', syncMode: 'manual' });
  assert.equal(alarms.sync, undefined, 'manual mode runs no alarm');

  const bad = await send({ type: 'setSync', syncMode: 'sometimes' });
  assert.equal(bad.ok, false);
});

test('setSync back to instant is accepted and clears the standing alarm (C1 regression)', async () => {
  await send({ type: 'setSync', syncMode: '60' });
  assert.equal(alarms.sync.periodInMinutes, 60);

  const result = await send({ type: 'setSync', syncMode: 'instant' });
  assert.equal(result.ok, true, 'instant must not be rejected as an unknown mode');

  await chrome.storage.local.set({ queue: [] });
  await send({ type: 'setSync', syncMode: 'instant' });
  assert.equal(alarms.sync, undefined, 'no standing interval alarm remains in instant mode');
});

test('a failed second chunk does not re-append the first on retry (F2 regression)', async () => {
  const rows = Array.from({ length: 600 }, (_, i) => queuedRow(`b${i}`));
  await chrome.storage.local.set({ queue: rows, syncMode: 'manual' });

  // First append (chunk 1, 500 rows) lands; second (chunk 2) fails once.
  let appendCalls = 0;
  nextStatus = (url) => {
    if (url.includes(':append')) { appendCalls += 1; return appendCalls === 2 ? 500 : 200; }
    return 200;
  };
  const first = await send({ type: 'syncNow' });
  assert.equal(first.ok, false, 'the batch reports failure when a chunk fails');

  // Retry: only the never-written rows remain queued.
  nextStatus = () => 200;
  await send({ type: 'syncNow' });

  const ids = appended.map((r) => r[COLUMN.id]);
  assert.equal(new Set(ids).size, ids.length, 'no row was appended twice across the failure+retry');
  assert.equal(new Set(ids).size, 600, 'every row landed exactly once');
});

test('the note is written through and the saved row comes back for optimistic display', async () => {
  const result = await send({
    type: 'saveTab',
    tab: { title: 'A', url: 'https://alpha.example/', note: 'my note' },
  });

  const [row] = appended;
  assert.equal(row[COLUMN.note], 'my note');
  assert.equal(result.row.note, 'my note', 'row returned to the popup');
  assert.equal(result.row.tab, 'Test', 'tagged with its sheet tab');
});

test('a note edited mid-flush is re-applied to the sheet, not lost (F3 regression)', async () => {
  // One row waiting; make its append pause so we can edit the note during the flush.
  await chrome.storage.local.set({ queue: [queuedRow('race')], syncMode: 'manual' });
  let resolveAppend;
  const gate = new Promise((r) => (resolveAppend = r));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (url.includes(':append')) { await gate; }
    return realFetch(url, init);
  };

  const flushing = send({ type: 'syncNow' });
  await settle(15);
  // While the append is gated, the user edits the queued row's note.
  await send({ type: 'setNote', tab: 'Test', id: 'id-race', note: 'edited during flush' });
  resolveAppend();
  await flushing;
  globalThis.fetch = realFetch;

  const put = requests.find((r) => r.method === 'PUT' && r.body?.values?.[0]?.[0] === 'edited during flush');
  assert.ok(put, 'the edited note is written to its cell after the append');
});

test('setNote finds the row by id and rewrites exactly one cell', async () => {
  tabValues.Test = [
    rowValues({ timestamp: 't1', id: 'row-a', title: 'A', url: 'https://a.example/' }),
    rowValues({ timestamp: 't2', id: 'row-b', title: 'B', url: 'https://b.example/' }),
  ];

  const result = await send({ type: 'setNote', tab: 'Test', id: 'row-b', note: '  remember this  ' });

  assert.equal(result.ok, true);
  assert.equal(result.note, 'remember this', 'trimmed');
  const update = requests.find((r) => r.method === 'PUT' && decodeURIComponent(r.url).includes("'Test'!J3"));
  assert.ok(update, 'PUT lands on the note column of sheet row 3 (header + 2nd data row)');
  assert.deepEqual(update.body.values, [['remember this']]);
});

test('setNote on a row deleted from the sheet fails with a clear message', async () => {
  tabValues.Test = [];
  const result = await send({ type: 'setNote', tab: 'Test', id: 'ghost', note: 'x' });
  assert.equal(result.ok, false);
  assert.match(result.error, /no longer exists/);
});

test('a tab with an outdated header is refused, not scrambled', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null, tabName: '' });
  driveFiles = [{ id: 'OLD', name: 'My SheetBookmark Collection' }];
  sheetTabs = [{ sheetId: 7, title: 'Test' }];
  oldHeader = ['timestamp', 'browser', 'profile', 'os', 'title', 'url', 'folder', 'source', 'id'];

  const result = await send({ type: 'connect', tabChoice: 'mine' });

  assert.equal(result.ok, false);
  assert.match(result.error, /column SheetBookmark needs \(note\)/, 'user gets an actionable message naming what is missing');
  assert.equal(appended.length, 0, 'nothing was written into the misaligned tab');
});

test('instant mode schedules a retry alarm only while the queue is non-empty', async () => {
  delete alarms.sync;

  // A failed flush leaves the row queued → the retry alarm must exist.
  await chrome.storage.session.clear();
  const original = chrome.identity.launchWebAuthFlow;
  chrome.identity.launchWebAuthFlow = async () => {
    throw new Error('User interaction required.');
  };
  await send({ type: 'saveTab', tab: { title: 'A', url: 'https://a.example/' } });
  assert.equal(alarms.sync?.periodInMinutes, 1, 'retry alarm scheduled while a row waits');

  // Sign-in returns, queue drains → the alarm is cleared: zero idle wakeups.
  chrome.identity.launchWebAuthFlow = original;
  await send({ type: 'authorize' });
  await settle(30);
  assert.equal(alarms.sync, undefined, 'no standing alarm once the queue is empty');
});

// --- Sheet → browser import -------------------------------------------------

test('importFromSheet copies only foreign, missing, safe bookmarks into a folder', async () => {
  sheetTabs = [
    { sheetId: 7, title: 'Test' },
    { sheetId: 8, title: 'Firefox — Laptop' },
  ];
  tabValues = {
    Test: [rowValues({ timestamp: 't', title: 'Mine', browser: 'Chrome', profile: 'Test', os: 'mac', source: 'toolbar', url: 'https://mine.example/' })],
    'Firefox — Laptop': [
      rowValues({ timestamp: 't', title: 'Alpha', browser: 'Firefox', profile: 'FF', os: 'linux', source: 'native', url: 'https://alpha.example/' }), // already in local tree
      rowValues({ timestamp: 't', title: 'Fresh', browser: 'Firefox', profile: 'FF', os: 'linux', source: 'native', url: 'https://fresh.example/' }),
      rowValues({ timestamp: 't', title: 'Evil', browser: 'Firefox', profile: 'FF', os: 'linux', source: 'native', url: 'javascript:alert(1)' }), // must never become a bookmark
    ],
  };

  const result = await send({ type: 'importFromSheet' });

  assert.equal(result.ok, true);
  assert.equal(result.imported, 1);

  const [folder, bookmark] = createdBookmarks;
  assert.equal(folder.title, 'SheetBookmark');
  assert.equal(folder.url, undefined, 'first creation is the folder');
  assert.equal(bookmark.url, 'https://fresh.example/');
  assert.equal(bookmark.parentId, 'bm1');
  assert.equal(createdBookmarks.length, 2, 'nothing else was created');

  // No echo: the imported bookmark firing onCreated must not be pushed back to the sheet.
  await listeners.created('y', { title: 'Fresh', url: 'https://fresh.example/', parentId: 'bm1' });
  await settle(20);
  assert.equal(appended.length, 0);
});

test('an imported bookmark’s onCreated echo is suppressed, not re-queued (F1 regression)', async () => {
  sheetTabs = [
    { sheetId: 7, title: 'Test' },
    { sheetId: 8, title: 'Firefox — Laptop' },
  ];
  tabValues = {
    'Firefox — Laptop': [rowValues({ timestamp: 't', id: 'f1', title: 'Fresh', url: 'https://fresh.example/' })],
  };

  const imported = await send({ type: 'importFromSheet' });
  assert.equal(imported.imported, 1);

  // The folder + bookmark creation fire onCreated for the imported URL.
  await listeners.created('x', { title: 'Fresh', url: 'https://fresh.example/', parentId: 'bm1' });
  await settle(30);

  const { queue } = await chrome.storage.local.get('queue');
  assert.equal((queue ?? []).length, 0, 'the echo must NOT enter this install’s upload queue');
  assert.equal(appended.length, 0, 'and must never be appended to the own tab');
});

test('importFromSheet reuses an existing Bookmark Sync folder', async () => {
  bookmarkSearchResults = [{ id: 'existing-folder', title: 'SheetBookmark' }];
  sheetTabs = [
    { sheetId: 7, title: 'Test' },
    { sheetId: 8, title: 'Edge' },
  ];
  tabValues = { Edge: [rowValues({ timestamp: 't', title: 'New', browser: 'Edge', profile: 'E', os: 'win', source: 'native', url: 'https://new.example/' })] };

  const result = await send({ type: 'importFromSheet' });

  assert.equal(result.imported, 1);
  assert.equal(createdBookmarks.length, 1, 'no second folder');
  assert.equal(createdBookmarks[0].parentId, 'existing-folder');
});

// --- Status, auth, disconnect ----------------------------------------------

test('a toolbar save never leaves a one-row collapsed cache (F7 regression)', async () => {
  // Popup had loaded the full list; the cache holds it.
  await store_setCache([
    fromValues(rowValues({ timestamp: 't', id: 'old1', title: 'Old one', url: 'https://old1.example/' })),
    fromValues(rowValues({ timestamp: 't', id: 'old2', title: 'Old two', url: 'https://old2.example/' })),
  ]);

  await send({ type: 'saveTab', tab: { title: 'New', url: 'https://new.example/' } });

  // The flush wipes the cache; the reseed must NOT rebuild it as just the new row.
  const { rowCache } = await chrome.storage.local.get('rowCache');
  const cached = rowCache?.rows ?? [];
  assert.ok(
    !(cached.length === 1 && cached[0].url === 'https://new.example/'),
    'the cached list must not collapse to only the just-saved bookmark',
  );
});

test('status reports the sync mode, tab and queue', async () => {
  await chrome.storage.local.set({ syncMode: '60', lastSyncAt: 123 });

  const status = await send({ type: 'status' });

  assert.equal(status.connected, true);
  assert.equal(status.syncMode, '60');
  assert.equal(status.tabName, 'Test');
  assert.equal(status.lastSyncAt, 123);
  assert.equal(status.queued, 0);
});

test('a 401 invalidates the token, re-authorizes, and retries the write', async () => {
  nextStatus = (url, index) => (index === 0 ? 401 : 200);

  const result = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });

  assert.equal(result.ok, true);
  assert.equal(requests[0].auth, 'Bearer good', 'first attempt uses the cached token');
  assert.equal(requests[1].auth, 'Bearer fresh', 'retry uses a token minted by launchWebAuthFlow');
  assert.equal(appended.length, 1);
});

test('deleting the whole sheet in Drive drops the connection but keeps the bookmark queued', async () => {
  await chrome.storage.local.set({ account: 'me@example.com' }); // known owner: a 404 really means deleted
  nextStatus = (url, index) => (index <= 1 ? 404 : 200); // listTabs 404, then sheetExists 404

  const result = await send({ type: 'saveTab', tab: { title: 'A', url: 'https://alpha.example/' } });

  assert.equal(result.ok, true);
  assert.equal(result.queued, true, 'the save is honest: kept, will sync after reconnect');
  const { sheetId, queue } = await chrome.storage.local.get(['sheetId', 'queue']);
  assert.equal(sheetId, '', 'dead connection cleared so the UI offers Connect again');
  assert.equal(queue.length, 1, 'nothing lost');
});

test('an offline toolbar save reports Saved-will-sync, never failure', async () => {
  throwNetwork = 5;

  const result = await send({ type: 'saveTab', tab: { title: 'A', url: 'https://alpha.example/' } });

  assert.equal(result.ok, true);
  assert.equal(result.queued, true);
  assert.equal(result.row.url, 'https://alpha.example/', 'row returned for optimistic display');
  const { queue } = await chrome.storage.local.get('queue');
  assert.equal(queue.length, 1);
});

test('editing the note of a row still in the upload queue edits the queue, no network', async () => {
  await chrome.storage.local.set({ queue: [queuedRow('pending')] });

  const result = await send({ type: 'setNote', tab: 'Test', id: 'id-pending', note: '  fresh note  ' });

  assert.equal(result.ok, true);
  assert.equal(result.note, 'fresh note');
  const { queue } = await chrome.storage.local.get('queue');
  assert.equal(queue[0].note, 'fresh note', 'queued row carries the note into its eventual flush');
  assert.equal(requests.length, 0, 'no API call was needed');
});

test('a 429 surfaces as a friendly queued-and-retrying message', async () => {
  nextStatus = () => 429;
  errorBody = { error: { message: 'Rate limit exceeded' } };

  const result = await send({ type: 'listRows', force: true });

  assert.equal(result.ok, false);
  assert.match(result.error, /rate limit.*upload automatically/i);
});

test('a consent where the checkbox was skipped is rejected with usable guidance', async () => {
  await chrome.storage.session.clear();
  const original = chrome.identity.launchWebAuthFlow;
  // Google "succeeds" but grants no scope — exactly what happens when the user
  // presses Continue without ticking the checkbox.
  chrome.identity.launchWebAuthFlow = async ({ url }) => {
    const state = new URL(url).searchParams.get('state');
    return `https://ext.chromiumapp.org/#access_token=scopeless&expires_in=3600&state=${state}`;
  };

  try {
    const result = await send({ type: 'authorize' });
    assert.equal(result.ok, false);
    assert.match(result.error, /tick the checkbox/i, 'tells the user exactly what to do');

    const { accessToken } = await chrome.storage.session.get('accessToken');
    assert.equal(accessToken, undefined, 'a scopeless token is never cached');
  } finally {
    chrome.identity.launchWebAuthFlow = original;
  }
});

test('a 403 insufficient-scope response invalidates the token and asks to sign in again', async () => {
  errorBody = { error: { message: 'Request had insufficient authentication scopes.', status: 'PERMISSION_DENIED' } };
  nextStatus = (url, index) => (index === 0 ? 403 : 200);

  const result = await send({ type: 'saveTab', tab: { title: 'A', url: 'https://alpha.example/' } });

  assert.equal(result.ok, false);
  assert.equal(result.needsAuth, true, 'surfaces as a sign-in prompt, not a dead-end error');
  assert.match(result.error, /sign in again/i);
  const { accessToken } = await chrome.storage.session.get('accessToken');
  assert.equal(accessToken, undefined, 'stale-scope token dropped');
  const { queue } = await chrome.storage.local.get('queue');
  assert.equal(queue.length, 1, 'the bookmark survives for after re-auth');
});

test('when sign-in fails the row stays queued and the badge is raised', async () => {
  await chrome.storage.session.clear();
  const original = chrome.identity.launchWebAuthFlow;
  chrome.identity.launchWebAuthFlow = async () => {
    throw new Error('User interaction required.');
  };

  try {
    const result = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });

    assert.equal(result.ok, false);
    assert.equal(result.needsAuth, true);
    assert.equal(appended.length, 0);

    const { queue, needsAuth } = await chrome.storage.local.get(['queue', 'needsAuth']);
    assert.equal(queue.length, 1, 'the bookmark must survive to be written after sign-in');
    assert.equal(needsAuth, true);
  } finally {
    chrome.identity.launchWebAuthFlow = original;
  }
});

test('disconnect clears the connection but keeps preferences', async () => {
  await chrome.storage.local.set({ importDone: true, syncMode: '15' });

  const result = await send({ type: 'disconnect' });

  assert.equal(result.ok, true);
  const stored = await chrome.storage.local.get(['sheetId', 'tabId', 'profileLabel', 'importDone', 'syncMode']);
  assert.equal(stored.sheetId, '');
  assert.equal(stored.tabId, null);
  assert.equal(stored.profileLabel, 'Test', 'the profile label survives sign-out');
  assert.equal(stored.importDone, true);
  assert.equal(stored.syncMode, '15');

  const { accessToken } = await chrome.storage.session.get('accessToken');
  assert.equal(accessToken, undefined, 'the cached token is dropped');
});

// --- 1.0.5 ------------------------------------------------------------------

test('disconnect forgets the sheet contents but keeps bookmarks waiting to upload', async () => {
  const waiting = { id: 'w1', url: 'https://waiting.example/', title: 'W', note: '' };
  await chrome.storage.local.set({
    queue: [waiting],
    seenUrls: ['https://old-one.example', 'https://old-two.example'],
    echoSuppress: { 'https://x.example': Date.now() + 60_000 },
  });
  await store_setCache([{ id: 'c1', url: 'https://old-one.example' }]);

  const result = await send({ type: 'disconnect' });

  assert.deepEqual(result, { ok: true, queued: 1 });
  const left = await chrome.storage.local.get(null);
  assert.deepEqual(left.queue, [waiting], 'nothing waiting is lost');
  assert.deepEqual(left.seenUrls, ['https://waiting.example'], 'only the waiting bookmark is remembered');
  assert.equal(left.rowCache, undefined, 'cached rows are gone');
  assert.equal(left.echoSuppress, undefined);
});

test('timestamps are local wall-clock time with the matching UTC offset', () => {
  const when = 1700000000000;
  const stamp = toStamp(when);
  assert.match(stamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal(Date.parse(stamp), when, 'the stamp is the exact instant');
  const local = new Date(when);
  assert.equal(Number(stamp.slice(11, 13)), local.getHours(), 'shows the local clock hour');
});

test('the row cache keeps the newest rows by date when over its cap', async () => {
  const old = Array.from({ length: 5000 }, (_, i) => ({ id: `o${i}`, timestamp: '2020-01-01T00:00:00+05:30' }));
  await setCache([{ id: 'newest', timestamp: '2026-12-01T10:00:00+01:00' }, ...old]);
  const { rows } = await getCache();
  assert.equal(rows.length, 5000);
  assert.equal(rows[0].id, 'newest', 'today’s bookmark survives the cut');
});

test('the UTC offset is formatted correctly west of Greenwich and for half-hour zones', () => {
  const real = Date.prototype.getTimezoneOffset;
  try {
    Date.prototype.getTimezoneOffset = () => 300; // New York in winter
    assert.match(toStamp(1700000000000), /-05:00$/);
    Date.prototype.getTimezoneOffset = () => -345; // Kathmandu
    assert.match(toStamp(1700000000000), /\+05:45$/);
    Date.prototype.getTimezoneOffset = () => 0; // UTC
    assert.match(toStamp(1700000000000), /\+00:00$/);
  } finally {
    Date.prototype.getTimezoneOffset = real;
  }
});

// --- 1.1.0 ------------------------------------------------------------------

const suggestionsFor = async (text) => {
  let got;
  await listeners.omniChanged(text, (list) => (got = list));
  return got;
};

test('address-bar search finds saved links from the local copy and the upload queue, newest first', async () => {
  await store_setCache([
    { id: 'a', tab: 'Test', title: 'Invoice template', url: 'https://docs.example/invoice', note: '#work', timestamp: '2026-01-01T10:00:00+05:30' },
    { id: 'b', tab: 'Firefox', title: 'Lisbon flights', url: 'https://fly.example/lis', note: 'check Friday #travel', timestamp: '2026-02-01T10:00:00+05:30' },
    { id: 'c', tab: 'Firefox', title: 'Invoice template (copy)', url: 'https://www.docs.example/invoice#top', note: '', timestamp: '2025-01-01T10:00:00+05:30' },
  ]);
  await chrome.storage.local.set({ queue: [{ id: 'q', title: 'Invoice Q&A <draft>', url: 'https://q.example/invoice', note: '', timestamp: '2026-03-01T10:00:00+05:30' }] });

  const found = await suggestionsFor('invoice');
  assert.deepEqual(found.map((s) => s.content), ['https://q.example/invoice', 'https://docs.example/invoice'], 'queued row first; the same page saved twice appears once');
  assert.equal(found[0].description, 'Invoice Q&amp;A &lt;draft&gt; — q.example', 'Chromium needs & and < escaped');

  assert.deepEqual((await suggestionsFor('#travel')).map((s) => s.content), ['https://fly.example/lis']);
  assert.deepEqual((await suggestionsFor('nothing-like-this')).length, 0);
  assert.equal(requests.length, 0, 'no network: it searches the copy on the device');
  assert.match(omni.fallback.description, /saved links/);
});

test('pressing Enter in the address bar opens the chosen link, the best match, or the sheet', async () => {
  await store_setCache([{ id: 'a', tab: 'Test', title: 'Invoice template', url: 'https://docs.example/invoice', note: '', timestamp: '2026-01-01T10:00:00+05:30' }]);

  await listeners.omniEntered('https://docs.example/invoice', 'newForegroundTab');
  await listeners.omniEntered('invoice', 'currentTab');
  await listeners.omniEntered('no match at all', 'newBackgroundTab');
  await listeners.omniEntered('javascript:alert(1)', 'currentTab');

  assert.deepEqual(omni.opened, [
    { how: 'new', url: 'https://docs.example/invoice', active: true },
    { how: 'current', url: 'https://docs.example/invoice' },
    { how: 'new', url: 'https://docs.google.com/spreadsheets/d/SHEET', active: false },
    { how: 'current', url: 'https://docs.google.com/spreadsheets/d/SHEET' },
  ], 'a javascript: address is never opened; it falls back to the sheet');
});

test('searchRows needs every word, and matches #tag exactly', () => {
  const rows = [
    { url: 'https://a.example', title: 'Homework tips', note: 'for school', timestamp: '2026-01-02' },
    { url: 'https://b.example', title: 'Plan', note: 'q3 #work', timestamp: '2026-01-01' },
  ];
  assert.deepEqual(searchRows(rows, 'work').map((r) => r.url), ['https://a.example', 'https://b.example']);
  assert.deepEqual(searchRows(rows, '#work').map((r) => r.url), ['https://b.example']);
  assert.deepEqual(searchRows(rows, 'plan q3').map((r) => r.url), ['https://b.example']);
  assert.deepEqual(searchRows(rows, '', 1).map((r) => r.url), ['https://a.example'], 'empty text lists the newest');
});

test('a save is searchable at once, without making a partial copy look complete', async () => {
  await send({ type: 'saveTab', tab: { title: 'First', url: 'https://first.example/' } });
  let cache = (await chrome.storage.local.get('rowCache')).rowCache;
  assert.deepEqual(cache.rows.map((r) => r.url), ['https://first.example/']);
  assert.equal(cache.at, 0, 'marked stale, so the popup still reloads the full list');

  await send({ type: 'listRows' });
  assert.ok(requests.some((q) => q.url.includes('values:batchGet')), 'the popup re-read the sheet');

  await send({ type: 'saveTab', tab: { title: 'Second', url: 'https://second.example/' } });
  cache = (await chrome.storage.local.get('rowCache')).rowCache;
  assert.equal(cache.rows[0].url, 'https://second.example/', 'added on top of the real list');
  assert.ok(cache.at > 0, 'a complete copy stays fresh');
  assert.equal(new Set(cache.rows.map((r) => r.id)).size, cache.rows.length, 'no row twice');
});

test('Export my browser bookmarks copies the tree again on request and skips what is there', async () => {
  await chrome.storage.local.set({ importDone: true });

  const first = await send({ type: 'exportBookmarks' });
  assert.deepEqual(first, { ok: true, exported: 2, queued: 0 });
  assert.deepEqual(urlsOf(), ['https://alpha.example/', 'https://beta.example/x']);

  const second = await send({ type: 'exportBookmarks' });
  assert.deepEqual(second, { ok: true, exported: 0, queued: 0 });
  assert.equal(appended.length, 2);

  await chrome.storage.local.set({ sheetId: '' });
  assert.deepEqual(await send({ type: 'exportBookmarks' }), { ok: false, error: 'Not connected' });
});

test('the review prompt is offered once, after 20 hand saves and a week of use', async () => {
  assert.equal((await send({ type: 'status' })).askReview, false);

  await send({ type: 'saveTab', tab: { title: 'A', url: 'https://alpha.example/' } });
  await chrome.storage.local.set({ importDone: true });
  await send({ type: 'exportBookmarks' });
  const counted = await chrome.storage.local.get(['saveCount', 'firstUsedAt']);
  assert.equal(counted.saveCount, 1, 'a hand save counts; an export does not');
  assert.ok(counted.firstUsedAt > 0);

  await chrome.storage.local.set({ saveCount: 20 });
  assert.equal((await send({ type: 'status' })).askReview, false, 'not within the first week');
  await chrome.storage.local.set({ firstUsedAt: Date.now() - 8 * 24 * 3600e3 });
  assert.equal((await send({ type: 'status' })).askReview, true);

  await send({ type: 'dismissReview' });
  assert.equal((await send({ type: 'status' })).askReview, false, 'never asked again');
});

// --- 1.2.0 ------------------------------------------------------------------

test('installing or updating builds the two right-click entries, without duplicates', async () => {
  await listeners.installed({ reason: 'update' });
  await listeners.installed({ reason: 'update' });
  assert.deepEqual(menus.map((m) => [m.id, m.contexts.join()]), [['save-link', 'link'], ['save-page', 'page,selection']]);
});

test('right-clicking a link saves it without opening it, with the selected text as the note', async () => {
  await listeners.menu({ menuItemId: 'save-link', linkUrl: 'https://linked.example/a', linkText: ' The linked article ', selectionText: 'worth reading' }, activeTab);
  await settle();
  const [row] = appended;
  assert.deepEqual([row[COLUMN.url], row[COLUMN.title], row[COLUMN.note], row[COLUMN.source]], ['https://linked.example/a', 'The linked article', 'worth reading', 'menu']);
  assert.equal(badges.at(-1), '✓', 'the toolbar icon confirms the save');
});

test('a link whose text the browser does not report is titled by its address, and the page entry saves the page', async () => {
  await listeners.menu({ menuItemId: 'save-link', linkUrl: 'https://linked.example/b' }, activeTab);
  await settle();
  await listeners.menu({ menuItemId: 'save-page', pageUrl: 'https://active.example/' }, activeTab);
  await settle();
  assert.deepEqual(appended.map((row) => [row[COLUMN.url], row[COLUMN.title]]), [
    ['https://linked.example/b', 'https://linked.example/b'],
    ['https://active.example/', 'Active page'],
  ]);
});

test('the keyboard shortcut saves the page you are on, and says no on a page that cannot be saved', async () => {
  await listeners.command('save-page');
  assert.deepEqual([urlsOf(), appended[0][COLUMN.source], badges.at(-1)], [['https://active.example/'], 'shortcut', '✓']);

  activeTab = { title: 'Settings', url: 'chrome://settings' };
  await listeners.command('save-page');
  assert.equal(appended.length, 1, 'nothing written');
  assert.equal(badges.at(-1), '!');

  await listeners.command('some-other-command');
  assert.equal(appended.length, 1);
});

test('the popup cannot pass its own source value for a save', async () => {
  await send({ type: 'saveTab', source: 'menu', tab: { title: 'A', url: 'https://alpha.example/' } });
  assert.equal(appended[0][COLUMN.source], 'toolbar');
});

test('save all open tabs writes the savable ones once, tagged with today’s date', async () => {
  tabValues = { Test: [rowValues({ id: 'x', url: 'https://already.example/' })] };
  await chrome.storage.local.set({ seenUrls: ['https://already.example'] });
  const tabs = [
    { title: 'One', url: 'https://one.example/' },
    { title: 'Settings', url: 'chrome://settings' },
    { title: 'Already', url: 'https://www.already.example/?utm_source=x' },
    { title: 'One again', url: 'https://one.example/#top' },
    { title: 'Two', url: 'https://two.example/' },
  ];

  const first = await send({ type: 'saveTabs', tabs });
  assert.deepEqual([first.ok, first.added, first.skipped], [true, 2, 2]);
  assert.match(first.tag, /^tabs-\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(first.rows.map((row) => [row.url, row.note, row.source, row.tab]), [
    ['https://one.example/', `#${first.tag}`, 'tabs', 'Test'],
    ['https://two.example/', `#${first.tag}`, 'tabs', 'Test'],
  ]);
  assert.equal(appended.length, 2);

  const second = await send({ type: 'saveTabs', tabs });
  assert.deepEqual([second.added, appended.length], [0, 2], 'pressing it again writes nothing');
  assert.deepEqual(await send({ type: 'saveTabs', tabs: [] }), { ok: true, added: 0, skipped: 0, tag: first.tag, rows: [] });
});

test('save all open tabs keeps the links when the upload fails, and says so', async () => {
  throwNetwork = 9;
  const result = await send({ type: 'saveTabs', tabs: [{ title: 'One', url: 'https://one.example/' }] });
  assert.deepEqual([result.ok, result.added, result.queued], [true, 1, true]);
  assert.equal((await chrome.storage.local.get('queue')).queue.length, 1);
});

// --- 1.3.0: data safety -----------------------------------------------------

const MOVED = ['timestamp', 'id', 'MY RATING', 'folder', 'browser', 'profile', 'os', 'source', 'title', 'url', 'note', 'status'];

test('rows follow the header: a column the user inserted does not shift what is saved', async () => {
  tabHeaders.Test = MOVED;

  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/', note: 'first' } });

  const call = requests.find((request) => request.url.includes(':append'));
  assert.ok(decodeURIComponent(call.url).includes("'Test'!A:L"), 'the write covers the user’s extra columns');
  const [cells] = appended;
  assert.equal(cells.length, 12);
  assert.deepEqual([cells[2], cells[8], cells[9], cells[10], cells[11]], ['', 'Alpha', 'https://alpha.example/', 'first', ''], 'the user’s own columns are left empty, ours land under their headers');

  const { rows } = await send({ type: 'listRows', force: true });
  assert.deepEqual([rows[0].title, rows[0].url, rows[0].note], ['Alpha', 'https://alpha.example/', 'first'], 'and they are read back by header too');

  await send({ type: 'setNote', tab: 'Test', id: rows[0].id, note: 'edited' });
  const edit = requests.filter((request) => request.method === 'PUT').at(-1);
  assert.ok(decodeURIComponent(edit.url).includes("'Test'!K2"), 'the note is rewritten in the moved note column');
});

test('a cleared header row is put back before anything is written', async () => {
  tabHeaders.Test = [];
  await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.deepEqual(tabHeaders.Test, HEADER);
  assert.equal(appended.length, 1);
});

test('a tab that lost a needed column is not written into, and the bookmark is kept', async () => {
  tabHeaders.Test = HEADER.filter((name) => name !== 'url');

  const saved = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.deepEqual([saved.ok, saved.queued, appended.length], [true, true, 0]);

  const retry = await send({ type: 'syncNow' });
  assert.match(retry.error, /column SheetBookmark needs \(url\)/);
  assert.equal((await chrome.storage.local.get('queue')).queue.length, 1, 'nothing lost');
});

test('joining a sheet that already has a tab with this name asks whose it is, once', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null });
  driveFiles = [{ id: 'EXIST', name: 'x' }];

  const asked = await send({ type: 'connect' });
  assert.deepEqual([asked.ok, asked.needsTabChoice, asked.choice, asked.tabName], [true, true, 'EXIST', 'Test']);
  assert.equal((await chrome.storage.local.get('sheetId')).sheetId, '', 'not connected until answered');

  const joined = await send({ type: 'connect', choice: 'EXIST', tabChoice: 'new' });
  assert.deepEqual([joined.ok, joined.tabName], [true, 'Test 2'], 'another computer gets its own tab');
  const stored = await chrome.storage.local.get(['tabId', 'tabName', 'profileLabel']);
  assert.deepEqual(stored, { tabId: 55, tabName: 'Test 2', profileLabel: 'Test 2' });

  await send({ type: 'saveTab', tab: { title: 'New', url: 'https://new-pc.example/' } });
  const write = requests.filter((request) => request.url.includes(':append')).at(-1);
  assert.ok(decodeURIComponent(write.url).includes("'Test 2'!A:J"), 'and writes there, not into the other computer’s tab');
});

test('reconnecting after Disconnect picks up this browser’s own tab without asking', async () => {
  await send({ type: 'disconnect' });
  driveFiles = [{ id: 'SHEET', name: 'x' }];

  const result = await send({ type: 'connect' });
  assert.deepEqual([result.ok, result.needsTabChoice, result.tabName], [true, undefined, 'Test']);
  assert.equal((await chrome.storage.local.get('tabId')).tabId, 7);
});

test('a refused storage write leaves nothing marked saved that is not also waiting', async () => {
  const realSet = chrome.storage.local.set;
  chrome.storage.local.set = async (patch) => {
    if (patch.queue?.length) throw new Error('QUOTA_BYTES quota exceeded');
    return realSet(patch);
  };
  try {
    const result = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
    assert.equal(result.ok, false);
  } finally {
    chrome.storage.local.set = realSet;
  }
  const left = await chrome.storage.local.get(['seenUrls', 'queue']);
  assert.deepEqual([left.seenUrls ?? [], left.queue ?? []], [[], []], 'so trying again will save it');

  const again = await send({ type: 'saveTab', tab: { title: 'Alpha', url: 'https://alpha.example/' } });
  assert.deepEqual([again.ok, appended.length], [true, 1]);
});

test('a large library is exported in parts, so the waiting list stays small', async () => {
  const realTree = chrome.bookmarks.getTree;
  const realSet = chrome.storage.local.set;
  let largestQueue = 0;
  chrome.bookmarks.getTree = async () => [{ children: Array.from({ length: 4500 }, (_, i) => ({ title: `B${i}`, url: `https://big.example/${i}` })) }];
  chrome.storage.local.set = async (patch) => {
    if (patch.queue) largestQueue = Math.max(largestQueue, patch.queue.length);
    return realSet(patch);
  };
  try {
    await chrome.storage.local.set({ importDone: true });
    const result = await send({ type: 'exportBookmarks' });
    assert.deepEqual([result.ok, result.exported, result.queued], [true, 4500, 0]);
  } finally {
    chrome.bookmarks.getTree = realTree;
    chrome.storage.local.set = realSet;
  }
  assert.equal(new Set(urlsOf()).size, 4500, 'every bookmark arrived once');
  assert.equal(largestQueue, 2000, 'never more than one part waiting');
});

test('a sheet in Drive’s trash is reported, and the report clears when it is restored', async () => {
  driveTrashed = true;
  assert.equal((await send({ type: 'listRows', force: true })).sheetTrashed, true);
  assert.equal((await send({ type: 'status' })).sheetTrashed, true);

  driveTrashed = false;
  assert.equal((await send({ type: 'listRows', force: true })).sheetTrashed, false);
});

// --- 2.0.0: naming this browser, and the optional browser star ---------------

test('a new profile label renames this browser’s tab and is used for new rows', async () => {
  await send({ type: 'saveTab', tab: { title: 'Old', url: 'https://old.example/' } });
  await send({ type: 'listRows', force: true });

  const result = await send({ type: 'setLabel', label: '  Firefox — Home PC  ' });
  assert.deepEqual(result, { ok: true, tabName: 'Firefox — Home PC', renamed: true });
  assert.deepEqual(sheetTabs, [{ sheetId: 7, title: 'Firefox — Home PC' }]);
  const stored = await chrome.storage.local.get(['tabName', 'profileLabel', 'tabId', 'rowCache']);
  assert.deepEqual([stored.tabName, stored.profileLabel, stored.tabId], ['Firefox — Home PC', 'Firefox — Home PC', 7]);
  assert.equal(stored.rowCache.rows[0].tab, 'Firefox — Home PC', 'cached rows point at the renamed tab');

  await send({ type: 'saveTab', tab: { title: 'New', url: 'https://new.example/' } });
  const write = requests.filter((request) => request.url.includes(':append')).at(-1);
  assert.ok(decodeURIComponent(write.url).includes("'Firefox — Home PC'!A:J"));
  assert.equal(appended.at(-1)[COLUMN.profile], 'Firefox — Home PC');
});

test('a label that another tab already uses is refused, and nothing is renamed', async () => {
  sheetTabs = [{ sheetId: 7, title: 'Test' }, { sheetId: 8, title: 'Chrome — Office' }];
  const result = await send({ type: 'setLabel', label: 'Chrome — Office' });
  assert.equal(result.ok, false);
  assert.match(result.error, /already named/);
  assert.equal(sheetTabs[0].title, 'Test');
  assert.equal((await chrome.storage.local.get('tabName')).tabName, 'Test');
});

test('before connecting, a label is only remembered', async () => {
  await chrome.storage.local.set({ sheetId: '', tabId: null });
  const result = await send({ type: 'setLabel', label: 'Work laptop' });
  assert.equal(result.ok, true);
  assert.equal(requests.length, 0);
  assert.equal((await chrome.storage.local.get('profileLabel')).profileLabel, 'Work laptop');
});

test('the browser star is off by default, and when on it adds one bookmark without a second row', async () => {
  await send({ type: 'saveTab', tab: { title: 'Plain', url: 'https://plain.example/' } });
  assert.equal(createdBookmarks.length, 0, 'off by default');

  await chrome.storage.local.set({ starInBrowser: true });
  await send({ type: 'saveTab', tab: { title: 'Starred', url: 'https://starred.example/' } });
  assert.deepEqual(createdBookmarks, [{ title: 'Starred', url: 'https://starred.example/' }]);

  // The browser reports the bookmark it was just asked to create; that must not be saved again.
  await listeners.created('bm1', { title: 'Starred', url: 'https://starred.example/' });
  await settle();
  assert.equal(urlsOf().filter((url) => url === 'https://starred.example/').length, 1);

  bookmarkSearchResults = [{ id: 'x', url: 'https://twice.example/' }];
  await send({ type: 'saveTab', tab: { title: 'Twice', url: 'https://twice.example/' } });
  assert.equal(createdBookmarks.length, 1, 'a page already bookmarked in the browser is left alone');
});
