/**
 * Sign-in against a simulated Google that behaves like the real one with several accounts:
 * silent renewal succeeds only when Google knows which account to use, and a token can only
 * open files belonging to its own account.
 */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const HEADER = ['timestamp', 'id', 'folder', 'browser', 'profile', 'os', 'source', 'title', 'url', 'note'];
const area = () => {
  let data = {};
  return {
    get: async (keys) => structuredClone(keys == null ? data : Object.fromEntries([keys].flat().filter((k) => k in data).map((k) => [k, data[k]]))),
    set: async (patch) => void Object.assign(data, structuredClone(patch)),
    remove: async (key) => void delete data[key],
    clear: async () => void (data = {}),
  };
};

const on = {};
const google = {};
let clock = 0;
const realNow = Date.now;
Date.now = () => realNow() + clock;

globalThis.__BOOKMARK_CLIENT_ID__ = 'test.apps.googleusercontent.com';
globalThis.__BOOKMARK_RETRY_MS__ = [1, 1];
const listener = (name) => ({ addListener: (fn) => (on[name] = fn) });
globalThis.chrome = {
  storage: { local: area(), session: area() },
  runtime: {
    onMessage: listener('message'), onStartup: listener('startup'), onInstalled: listener('installed'),
    openOptionsPage: async () => {}, getPlatformInfo: async () => ({ os: 'win' }),
    getBrowserInfo: async () => ({ name: 'Firefox' }),
  },
  bookmarks: {
    onCreated: listener('created'), get: async () => [], search: async () => [],
    getTree: async () => [{ children: [{ title: 'Old', url: 'https://old.example/' }] }],
  },
  alarms: { create: () => {}, clear: async () => {}, onAlarm: listener('alarm') },
  action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
  identity: {
    getRedirectURL: () => 'https://abc.extensions.allizom.org/',
    launchWebAuthFlow: async (details) => {
      for (const key of Object.keys(details)) assert.ok(['url', 'interactive'].includes(key), `Firefox rejects "${key}"`);
      const q = new URL(details.url).searchParams;
      const call = { interactive: details.interactive, hint: q.get('login_hint'), prompt: q.get('prompt') };
      google.calls.push(call);
      if (google.offline > 0) { google.offline -= 1; throw new Error('Requires user interaction'); } // Firefox's text for a dead network too
      const back = (hash) => `${q.get('redirect_uri')}#state=${q.get('state')}&${hash}`;
      const known = google.accounts.includes(call.hint) ? call.hint : google.accounts.length === 1 ? google.accounts[0] : null;
      const who = details.interactive ? (google.pick ?? known) : known;
      if (!who || (!details.interactive && !google.consented.has(who))) {
        return back('error=interaction_required&error_subtype=access_denied');
      }
      google.consented.add(who);
      return back(`access_token=${who}|${(google.issued += 1)}&expires_in=3600&scope=https://www.googleapis.com/auth/drive.file`);
    },
  },
};

globalThis.fetch = async (url, init = {}) => {
  if (google.netDown) throw new TypeError('NetworkError when attempting to fetch resource.');
  const who = init.headers.Authorization.slice(7).split('|')[0];
  const reply = (status, body = {}) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  if (url.includes('/drive/v3/about')) return google.aboutFails ? reply(500) : reply(200, { user: { emailAddress: who } });
  if (url.includes('/drive/v3/files?')) return reply(200, { files: Object.values(google.sheets).filter((s) => s.owner === who).map(({ id }) => ({ id, name: id })) });
  if (init.method === 'POST' && url.endsWith('/v4/spreadsheets')) {
    const title = JSON.parse(init.body).sheets[0].properties.title;
    const id = `sheet-${who}`;
    google.sheets[id] = { id, owner: who, tabs: [{ sheetId: 1, title }], rows: [] };
    return reply(200, { spreadsheetId: id, sheets: [{ properties: { sheetId: 1, title } }] });
  }
  const sheet = google.sheets[url.match(/(?:spreadsheets|files)\/([^/?:]+)/)?.[1]];
  if (!sheet || sheet.owner !== who) return reply(404, { error: { message: 'Requested entity was not found.' } });
  if (url.includes('/files/')) return reply(200, { id: sheet.id, trashed: false });
  if (url.includes('fields=sheets.properties')) return reply(200, { sheets: sheet.tabs.map((properties) => ({ properties })) });
  if (url.includes(':append')) { sheet.rows.push(...JSON.parse(init.body).values); return reply(200); }
  if (/!1%3A1(\?|$)/.test(url)) return reply(200, { values: [HEADER] });
  if (url.includes('batchGet')) return reply(200, { valueRanges: [{ values: [HEADER, ...sheet.rows] }] });
  return reply(200, { values: [HEADER, ...sheet.rows] });
};

await import('../src/background.js');
const send = (message) => new Promise((resolve) => on.message(message, {}, resolve));
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const save = (n) => send({ type: 'saveTab', tab: { title: `p${n}`, url: `https://p${n}.example/` } });
const urls = (who) => (google.sheets[`sheet-${who}`]?.rows ?? []).map((row) => row[8]);
const hourPasses = () => (clock += 3600_000);
const restart = async () => { await chrome.storage.session.clear(); on.startup(); await settle(); };
const windows = () => google.calls.filter((c) => c.interactive).length;
const A = 'a@example.com';
const B = 'b@example.com';

beforeEach(async () => {
  Object.assign(google, { accounts: [A, B], consented: new Set(), pick: A, offline: 0, netDown: false, aboutFails: false, calls: [], issued: 0, sheets: {} });
  clock = 0;
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
});
const connect = async () => { const r = await send({ type: 'connect' }); assert.equal(r.ok, true, r.error); google.pick = null; return r; };

test('two accounts: one sign-in lasts through 50 hourly renewals and restarts', async () => {
  await connect();
  assert.equal(google.calls[0].prompt, 'select_account', 'first Connect lets the user choose');
  for (let i = 0; i < 50; i += 1) {
    if (i % 5 === 4) await restart(); else hourPasses();
    assert.equal((await save(i)).ok, true);
  }
  assert.equal(windows(), 1, 'Google window opened exactly once');
  assert.equal(urls(A).length, 51, 'every bookmark arrived, once');
  assert.equal((await send({ type: 'status' })).needsAuth, false);
  assert.ok(google.calls.slice(1).every((c) => c.hint === A && c.prompt === 'none'));
});

test('upgrade from 1.0.3: one sign-in teaches the account, then it stays signed in', async () => {
  google.sheets[`sheet-${A}`] = { id: `sheet-${A}`, owner: A, tabs: [{ sheetId: 1, title: 'T' }], rows: [] };
  await chrome.storage.local.set({ sheetId: `sheet-${A}`, tabId: 1, tabName: 'T', importDone: true, needsAuth: true });
  assert.equal((await send({ type: 'authorize' })).ok, true);
  google.pick = null;
  assert.equal((await chrome.storage.local.get('account')).account, A);
  await restart(); await save(1); hourPasses(); await save(2);
  assert.equal(windows(), 1);
  assert.equal(urls(A).length, 2);
});

test('upgrade, wrong account chosen: sheet is kept and the right account still works', async () => {
  google.sheets[`sheet-${A}`] = { id: `sheet-${A}`, owner: A, tabs: [{ sheetId: 1, title: 'T' }], rows: [] };
  await chrome.storage.local.set({ sheetId: `sheet-${A}`, tabId: 1, tabName: 'T', importDone: true, needsAuth: true });
  google.pick = B;
  const wrong = await send({ type: 'authorize' });
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /account/);
  assert.equal((await send({ type: 'status' })).connected, true, 'sheet not forgotten');
  assert.equal((await chrome.storage.local.get('account')).account, undefined, 'wrong account not learned');
  google.pick = A;
  assert.equal((await send({ type: 'authorize' })).ok, true);
});

test('known account, user picks another in the window: refused by name, no second sheet', async () => {
  await connect(); await restart(); google.consented.clear(); google.pick = B;
  const r = await send({ type: 'authorize' });
  assert.equal(r.ok, false);
  assert.match(r.error, /a@example\.com/);
  assert.equal((await send({ type: 'status' })).connected, true);
  assert.deepEqual(Object.keys(google.sheets), [`sheet-${A}`]);
});

test('a brief network failure at renewal is retried, not shown as signed out', async () => {
  await connect(); await restart(); google.offline = 2;
  assert.equal((await save(1)).ok, true);
  assert.equal((await send({ type: 'status' })).needsAuth, false);
  assert.ok(urls(A).includes('https://p1.example/'));
});

test('long offline: bookmark is queued without a sign-in prompt and uploads later', async () => {
  await connect(); await restart(); google.offline = 99; google.netDown = true;
  const r = await save(1);
  assert.equal(r.queued, true);
  const status = await send({ type: 'status' });
  assert.equal(status.needsAuth, false); assert.equal(status.queued, 1);
  google.offline = 0; google.netDown = false;
  on.alarm({ name: 'sync' }); await settle();
  assert.equal((await send({ type: 'status' })).queued, 0);
  assert.equal(windows(), 1);
});

test('really signed out of Google: asks to sign in, keeps the bookmark, logs why', async () => {
  await connect(); await restart(); google.accounts = [B];google.consented.clear();
  const r = await save(1);
  assert.equal(r.needsAuth, true);
  assert.equal((await send({ type: 'status' })).queued, 1);
  assert.match(JSON.stringify((await chrome.storage.local.get('errorLog')).errorLog), /silent-sign-in.*interaction_required/);
});

test('online but Google shows a page instead of redirecting: asks to sign in', async () => {
  await connect(); await restart(); google.offline = 99;
  assert.equal((await save(1)).needsAuth, true);
  assert.equal((await send({ type: 'status' })).queued, 1);
});

test('Drive cannot name the account: sign-in still works', async () => {
  google.aboutFails = true; await connect();
  assert.equal((await save(1)).ok, true);
});

test('disconnect then connect another account: new sheet gets the existing bookmarks', async () => {
  await connect(); await send({ type: 'disconnect' }); google.pick = B;
  const r = await connect();
  assert.equal(r.imported, 1);
  assert.deepEqual(urls(B), ['https://old.example/']);
});

test('many callers at once after a restart share one renewal', async () => {
  await connect(); await restart(); const before = google.calls.length;
  await Promise.all([send({ type: 'listRows', force: true }), save(1), save(2), send({ type: 'syncNow' })]);
  assert.equal(google.calls.length - before, 1);
});
