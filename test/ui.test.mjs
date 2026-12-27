/**
 * Boots the real popup.js and options.js against the DOM harness. These entry points are
 * never loaded by the background tests; this confirms their init() runs end to end —
 * parsing each page's actual HTML, wiring handlers, rendering rows — without throwing.
 *
 * This file exercises a *configured* build. test/publisher.test.mjs covers the other
 * branch (no client id), which needs its own process because config.js reads the id once.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { freshImport, installGlobals, settle } from './dom-harness.mjs';

// Must be set before anything imports config.js.
globalThis.__BOOKMARK_CLIENT_ID__ = 'test-client.apps.googleusercontent.com';

const uiDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/ui');
const page = (name) => readFileSync(path.join(uiDir, name), 'utf8');
const script = (name) => freshImport(path.join(uiDir, name));

test('options.js offers the Connect button and sync controls when not yet connected', async () => {
  installGlobals(page('options.html'), { status: { ok: true, connected: false } });

  await script('options.js');
  await settle();

  const doc = globalThis.document;
  assert.equal(doc.getElementById('unconfigured').classList.contains('hidden'), true, 'build has a client id');
  assert.equal(doc.getElementById('connect').disabled, false, 'Connect is clickable');
  assert.equal(doc.getElementById('disconnected-state').classList.contains('hidden'), false);
  assert.equal(doc.getElementById('connected-state').classList.contains('hidden'), true);

  // The whole point of the redesign: users are asked for none of this any more.
  assert.equal(doc.getElementById('client-id'), null, 'no client id field');
  assert.equal(doc.getElementById('sheet'), null, 'no sheet URL field');

  assert.equal(doc.getElementById('sync-mode').value, 'instant', 'default cadence pre-selected');
  assert.equal(typeof doc.getElementById('sync-mode').onchange, 'function', 'cadence change wired');
  assert.equal(doc.getElementById('sync-now').disabled, true, 'sync tools parked until connected');
  assert.equal(doc.getElementById('profile').placeholder, 'Chrome — macOS', 'label pre-filled from UA + platform');
  for (const id of ['connect', 'disconnect', 'open-sheet', 'sync-now', 'import-others', 'reset']) {
    assert.equal(typeof doc.getElementById(id).onclick, 'function', `${id} handler wired`);
  }
});

test('options.js shows the connected state and this install’s tab name', async () => {
  installGlobals(page('options.html'), {
    status: { ok: true, connected: true, needsAuth: false, sheetId: 'SHEET', tabName: 'Chrome — MacBook' },
  });

  await script('options.js');
  await settle();

  const doc = globalThis.document;
  assert.equal(doc.getElementById('connected-state').classList.contains('hidden'), false, 'connected panel shown');
  assert.equal(doc.getElementById('disconnected-state').classList.contains('hidden'), true, 'Connect button hidden');
  assert.equal(doc.getElementById('tab-name').textContent, 'Chrome — MacBook', 'own tab surfaced to the user');
  assert.equal(doc.getElementById('sync-now').disabled, false, 'sync tools unlocked');
});

test('popup.js renders rows from the sheet and wires its controls', async () => {
  const rows = [
    {
      timestamp: '2026-07-01T10:00:00.000Z',
      browser: 'Chrome',
      profile: 'Work — Chrome',
      title: 'Anthropic',
      url: 'https://anthropic.com',
      folder: '',
    },
    {
      timestamp: '2026-06-20T10:00:00.000Z',
      browser: 'Firefox',
      profile: 'Home — Firefox',
      title: 'MDN',
      url: 'https://developer.mozilla.org',
      folder: '',
    },
  ];
  const status = { ok: true, connected: true, needsAuth: false, profile: 'Work — Chrome', sheetId: 'SHEET', queued: 0 };
  const { messages } = installGlobals(page('popup.html'), { status, rows });

  await script('popup.js');
  await settle(40);

  const doc = globalThis.document;
  assert.ok(messages.some((m) => m.type === 'status'), 'asked background for status');
  assert.ok(messages.some((m) => m.type === 'listRows'), 'requested rows');
  assert.equal(doc.getElementById('profile-label').textContent, 'Work — Chrome');
  assert.equal(doc.getElementById('list').children.length, 2, 'both bookmarks rendered');
  assert.equal(doc.getElementById('main').classList.contains('hidden'), false, 'main panel visible');
  assert.equal(typeof doc.getElementById('save-tab').onclick, 'function', 'save handler wired');
  assert.equal(typeof doc.getElementById('search').oninput, 'function', 'search handler wired');
  assert.match(doc.getElementById('count').textContent, /2 saved/);
});

test('an expired session shows the amber pill and a Sign-in-again button in place', async () => {
  installGlobals(page('options.html'), {
    status: { ok: true, connected: true, needsAuth: true, sheetId: 'S', tabName: 'Chrome — Mac' },
  });

  await script('options.js');
  await settle();

  const doc = globalThis.document;
  assert.equal(doc.getElementById('conn-pill').textContent, 'Signed out');
  assert.ok(doc.getElementById('conn-pill').className.includes('warn'));
  assert.equal(doc.getElementById('reauth').classList.contains('hidden'), false, 'recovery button is right there');
  assert.equal(typeof doc.getElementById('reauth').onclick, 'function');
});

test('an install that synced before offers to REconnect, not connect', async () => {
  const ctx = installGlobals(page('options.html'), { status: { ok: true, connected: false } });
  ctx.store.set('tabName', 'Chrome — Mac');

  await script('options.js');
  await settle();

  assert.equal(globalThis.document.getElementById('connect-label').textContent, 'Reconnect Google Sheets');
});

test('Copy diagnostics assembles version, environment and settings', async () => {
  const ctx = installGlobals(page('options.html'), { status: { ok: true, connected: true, tabName: 'T' } });
  ctx.store.set('syncMode', 'instant');

  await script('options.js');
  await settle();

  const doc = globalThis.document;
  assert.equal(typeof doc.getElementById('report-issue').onclick, 'function', 'issue button wired');
  await doc.getElementById('copy-diag').onclick();

  assert.match(ctx.clipboard, /SheetBookmark v1\.0\.0 — Chrome · macOS/);
  assert.match(ctx.clipboard, /upload: instant/);
  assert.match(ctx.clipboard, /recent errors: none/);
});

test('the note field pre-fills on open and the user\'s edit is what gets saved', async () => {
  const status = { ok: true, connected: true, needsAuth: false, profile: 'W', sheetId: 'S', queued: 0 };
  const { messages } = installGlobals(page('popup.html'), { status, rows: [] });

  await script('popup.js');
  await settle(40);

  const doc = globalThis.document;
  assert.equal(doc.getElementById('note').value, 'A sample description', 'pre-filled from the page');

  doc.getElementById('note').value = 'my own words';
  await doc.getElementById('save-tab').onclick();

  const save = messages.find((m) => m.type === 'saveTab');
  assert.equal(save.tab.note, 'my own words', 'the edited note wins');
});

test('the per-row pencil opens a single editor and saves via setNote', async () => {
  const rows = [
    { timestamp: '2026-07-01T10:00:00+05:30', id: 'r1', tab: 'Chrome — Mac', browser: 'Chrome', profile: 'W', title: 'A', url: 'https://a.dev', note: '' },
    { timestamp: '2026-06-01T10:00:00+05:30', id: 'r2', tab: 'Chrome — Mac', browser: 'Chrome', profile: 'W', title: 'B', url: 'https://b.dev', note: 'old' },
  ];
  const status = { ok: true, connected: true, needsAuth: false, profile: 'W', sheetId: 'S', queued: 0 };
  const { messages } = installGlobals(page('popup.html'), { status, rows });

  await script('popup.js');
  await settle(40);

  const doc = globalThis.document;
  const list = doc.getElementById('list');
  const firstRow = list.children[0];
  const pencil = firstRow.children[0].children[1]; // row-line > [row-btn, note-btn]
  assert.equal(pencil.getAttribute('aria-label'), 'Add a note', 'the icon has a spoken name');
  assert.equal(pencil.children[0].tagName, 'SVG', 'a drawn pencil, not the ✎ character');

  pencil.onclick();
  const editor = firstRow.children[1];
  assert.equal(editor.className, 'note-editor', 'editor appears inside the row');

  const [input, saveBtn] = editor.children;
  input.value = 'fresh note';
  await saveBtn.onclick();

  const sent = messages.find((m) => m.type === 'setNote');
  assert.equal(sent.id, 'r1');
  assert.equal(sent.tab, 'Chrome — Mac');
  assert.equal(sent.note, 'fresh note');
});

test('the save button reads Already saved when the page is in the sheet', async () => {
  const status = { ok: true, connected: true, needsAuth: false, profile: 'W', sheetId: 'S', queued: 0 };
  const ctx = installGlobals(page('popup.html'), { status, rows: [] });
  ctx.savedState = true;

  await script('popup.js');
  await settle(40);

  const doc = globalThis.document;
  assert.equal(doc.getElementById('save-label').textContent, '✓ Already saved');
  assert.equal(doc.getElementById('save-tab').classList.contains('is-saved'), true);
  assert.equal(typeof doc.getElementById('save-tab').onclick, 'function', 'still clickable — a click verifies and can heal');
});

test('popup.js shows the setup notice when not connected', async () => {
  installGlobals(page('popup.html'), { status: { ok: true, connected: false } });

  await script('popup.js');
  await settle();

  const doc = globalThis.document;
  assert.equal(doc.getElementById('notice').classList.contains('hidden'), false, 'setup notice visible');
  assert.equal(doc.getElementById('main').classList.contains('hidden'), true, 'main panel stays hidden');
  assert.equal(typeof doc.getElementById('notice-action').onclick, 'function', 'setup CTA wired');
});

// --- 1.0.5 ------------------------------------------------------------------

test('options shows the consent hint, and Disconnect says how many bookmarks are waiting', async () => {
  const ctx = installGlobals(page('options.html'), { status: { ok: true, connected: true, tabName: 'T' } });
  ctx.disconnectResult = { ok: true, queued: 2 };

  await script('options.js');
  await settle();
  const doc = globalThis.document;
  // The DOM stand-in does not parse text, so read the hint from the page source.
  assert.match(page('options.html'), /id="connect-hint">\s*On Google’s screen, tick the box/);
  assert.ok(doc.getElementById('connect-hint'), 'hint element exists');

  await doc.getElementById('disconnect').onclick();
  assert.match(doc.getElementById('status').textContent, /2 bookmarks are waiting and will upload when you reconnect/);
});

test('settings offer Export my browser bookmarks and report the result', async () => {
  const ctx = installGlobals(page('options.html'), { status: { ok: true, connected: true, tabName: 'T' } });
  ctx.exportResult = { ok: true, exported: 3, queued: 0 };
  await script('options.js');
  await settle();
  const doc = globalThis.document;

  assert.equal(doc.getElementById('export-mine').disabled, false);
  await doc.getElementById('export-mine').onclick();
  assert.equal(doc.getElementById('sync-status').textContent, 'Exported 3 bookmarks to your sheet.');
});

test('connecting asks whose tab it is when the name is taken, and “another computer” gets a new one', async () => {
  const ctx = installGlobals(page('options.html'), { status: { ok: true, connected: false } });
  ctx.connectResult = (msg) =>
    msg.tabChoice ? { ok: true, tabName: 'Chrome — macOS 2' } : { ok: true, needsTabChoice: true, choice: 'SHEET', tabName: 'Chrome — macOS' };
  await script('options.js');
  await settle();
  const doc = globalThis.document;

  await doc.getElementById('connect').onclick();
  assert.equal(doc.getElementById('tab-choice').classList.contains('hidden'), false);
  assert.equal(doc.getElementById('tab-choice-name').textContent, 'Chrome — macOS');
  assert.equal(doc.getElementById('connected-state').classList.contains('hidden'), true, 'not connected until answered');

  await doc.getElementById('tab-new').onclick();
  const answer = ctx.messages.filter((m) => m.type === 'connect').at(-1);
  assert.deepEqual([answer.choice, answer.tabChoice], ['SHEET', 'new']);
  assert.equal(doc.getElementById('tab-choice').classList.contains('hidden'), true);
  assert.equal(doc.getElementById('profile').value, 'Chrome — macOS 2', 'the label shows this computer’s new name');
});

test('changing the profile label renames the tab, and the browser-star setting is saved', async () => {
  const ctx = installGlobals(page('options.html'), { status: { ok: true, connected: true, tabName: 'Firefox — Windows' } });
  await script('options.js');
  await settle();
  const doc = globalThis.document;

  await doc.getElementById('profile').onchange({ target: { value: 'Firefox — Home PC' } });
  assert.equal(ctx.messages.find((m) => m.type === 'setLabel').label, 'Firefox — Home PC');
  assert.equal(doc.getElementById('tab-name').textContent, 'Firefox — Home PC');
  assert.match(doc.getElementById('status').textContent, /now named “Firefox — Home PC”/);

  assert.equal(doc.getElementById('star-in-browser').checked, false, 'off by default');
  await doc.getElementById('star-in-browser').onchange({ target: { checked: true } });
  assert.equal(ctx.store.get('starInBrowser'), true);
});

// Popup tests come last: saveActiveTab repaints its label on a 1.5 s timer, which must
// still find the popup page installed.
test('on an already-saved page the popup shows the saved note and the button updates it', async () => {
  const status = { ok: true, connected: true, needsAuth: false, profile: 'W', sheetId: 'S', tabName: 'Test', queued: 0 };
  const saved = { id: 'r1', tab: 'Test', url: 'https://www.sample.example/?utm_source=x', title: 'Sample', note: 'for project X', timestamp: '2026-07-23T10:00:00+05:30' };
  const other = { id: 'r2', tab: 'Firefox', url: 'https://sample.example/', title: 'Sample', note: 'someone else', timestamp: '2026-07-22T10:00:00+05:30' };
  const ctx = installGlobals(page('popup.html'), { status, rows: [other, saved] });
  ctx.savedState = true;

  await script('popup.js');
  await settle(40);

  const doc = globalThis.document;
  assert.equal(doc.getElementById('note').value, 'for project X', 'the saved note, not the page description');
  assert.equal(doc.getElementById('save-label').textContent, '✓ Saved', 'nothing to do yet');

  await doc.getElementById('save-tab').onclick();
  assert.equal(ctx.messages.some((m) => m.type === 'setNote' || m.type === 'saveTab'), false, 'unchanged note sends nothing');

  doc.getElementById('note').value = 'for project X and Y';
  doc.getElementById('note').oninput();
  assert.equal(doc.getElementById('save-label').textContent, 'Save changes', 'the button says there is something to save');
  assert.equal(doc.getElementById('save-tab').classList.contains('is-saved'), false, 'and looks like an action again');
  await doc.getElementById('save-tab').onclick();
  assert.equal(doc.getElementById('save-label').textContent, 'Changes saved ✓');
  const update = ctx.messages.find((m) => m.type === 'setNote');
  assert.deepEqual({ tab: update.tab, id: update.id, note: update.note }, { tab: 'Test', id: 'r1', note: 'for project X and Y' });
  assert.equal(ctx.messages.some((m) => m.type === 'saveTab'), false, 'never re-saved');
});

test('after a fresh save the next click updates that row’s note instead of clearing it', async () => {
  const status = { ok: true, connected: true, needsAuth: false, profile: 'W', sheetId: 'S', tabName: 'Test', queued: 0 };
  const ctx = installGlobals(page('popup.html'), { status, rows: [] });

  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;
  doc.getElementById('note').value = 'first note';
  await doc.getElementById('save-tab').onclick();
  assert.equal(doc.getElementById('note').value, 'first note', 'the box keeps showing what is saved');

  await doc.getElementById('save-tab').onclick();
  assert.equal(ctx.messages.filter((m) => m.type === 'saveTab').length, 1);
  assert.equal(ctx.messages.some((m) => m.type === 'setNote'), false, 'no accidental note wipe');
});

// --- 1.1.0 ------------------------------------------------------------------

const connected = { ok: true, connected: true, needsAuth: false, profile: 'W', sheetId: 'S', tabName: 'Test', queued: 0 };
const row = (id, note, extra = {}) => ({ id, tab: 'Test', title: `T${id}`, url: `https://${id}.example/`, note, timestamp: '2026-07-23T10:00:00+05:30', ...extra });

test('the tag box is stored inside the note as #words', async () => {
  const ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;

  doc.getElementById('note').value = 'compare prices';
  doc.getElementById('tags').value = 'Travel, #lisbon';
  await doc.getElementById('save-tab').onclick();

  assert.equal(ctx.messages.find((m) => m.type === 'saveTab').tab.note, 'compare prices #travel #lisbon');
  assert.equal(doc.getElementById('note').value, 'compare prices', 'the boxes show the saved text…');
  assert.equal(doc.getElementById('tags').value, 'travel lisbon', '…and the saved tags');
});

test('a saved page shows its text and tags in their own boxes, and only a real change is written', async () => {
  const saved = row('sample', 'for project X #Work', { url: 'https://sample.example/' });
  const ctx = installGlobals(page('popup.html'), { status: connected, rows: [saved] });
  ctx.savedState = true;
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;

  assert.equal(doc.getElementById('note').value, 'for project X');
  assert.equal(doc.getElementById('tags').value, 'work');

  await doc.getElementById('save-tab').onclick();
  assert.equal(ctx.messages.some((m) => m.type === 'setNote'), false, 'tag case alone is not a change');

  doc.getElementById('tags').value = 'work urgent';
  doc.getElementById('tags').oninput();
  assert.equal(doc.getElementById('save-label').textContent, 'Save changes', 'a tag edit counts as a change too');
  await doc.getElementById('save-tab').onclick();
  assert.equal(ctx.messages.find((m) => m.type === 'setNote').note, 'for project X #work #urgent');
});

test('the most-used tags filter the list, and used tags are offered under the tag box', async () => {
  const rows = [row('a', '#work'), row('b', 'x #work #travel'), row('c', 'plain')];
  installGlobals(page('popup.html'), { status: connected, rows });
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;
  const labels = (id) => doc.getElementById(id).children.map((chip) => chip.textContent);

  assert.deepEqual(labels('tag-chips'), ['#work', '#travel']);
  assert.deepEqual(labels('tag-suggest'), ['+ sample', '+ work', '+ travel'], 'the site’s name first, then the most-used tags');
  assert.equal(doc.getElementById('list').children.length, 3);

  doc.getElementById('tag-chips').children[1].onclick();
  assert.equal(doc.getElementById('list').children.length, 1, 'only the #travel row');
  assert.equal(doc.getElementById('count').textContent, '1 of 3');

  doc.getElementById('tag-chips').children[1].onclick();
  assert.equal(doc.getElementById('list').children.length, 3, 'clicking the active tag clears it');

  doc.getElementById('tag-suggest').children[1].onclick();
  assert.equal(doc.getElementById('tags').value, 'work');
  assert.deepEqual(labels('tag-suggest'), ['+ sample', '+ travel'], 'a tag already in the box is not offered again');
});

test('the review line appears only when asked for, and either answer dismisses it for good', async () => {
  let ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  await script('popup.js');
  await settle(40);
  assert.equal(globalThis.document.getElementById('review').classList.contains('hidden'), true);

  ctx = installGlobals(page('popup.html'), { status: { ...connected, askReview: true, browser: 'Firefox' }, rows: [] });
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;
  assert.equal(doc.getElementById('review').classList.contains('hidden'), false);

  doc.getElementById('review-no').onclick();
  assert.equal(doc.getElementById('review').classList.contains('hidden'), true);
  assert.equal(ctx.messages.filter((m) => m.type === 'dismissReview').length, 1);
});

// --- 1.2.0 ------------------------------------------------------------------

test('Save all open tabs asks for the tab permission on the click, then sends this window’s tabs', async () => {
  const ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  ctx.saveTabsResult = { ok: true, added: 1, skipped: 2, rows: [row('new', '#tabs-2026-12-27')] };
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;

  assert.equal(ctx.requested, undefined, 'nothing is asked for before the click');
  ctx.tabsAllowed = false; // asking must not depend on a check first: Firefox refuses a request made after any wait
  await doc.getElementById('save-all').onclick();

  assert.deepEqual(ctx.requested, { permissions: ['tabs'] });
  assert.deepEqual(ctx.messages.find((m) => m.type === 'saveTabs').tabs, [{ title: 'Sample Tab', url: 'https://sample.example/' }]);
  assert.equal(doc.getElementById('save-all').textContent, 'Saved 1 tab · 2 already saved');
  assert.equal(doc.getElementById('list').children.length, 1, 'the saved tab appears in the list');
});

test('Save all open tabs does nothing when the permission is refused', async () => {
  const ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  ctx.grant = false;
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;

  await doc.getElementById('save-all').onclick();
  assert.equal(ctx.messages.some((m) => m.type === 'saveTabs'), false);
  assert.match(doc.getElementById('save-all').textContent, /Not allowed/);
});

// --- 1.3.0 ------------------------------------------------------------------

test('the popup warns when the sheet is in Drive’s trash', async () => {
  const ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  ctx.sheetTrashed = true;
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;

  assert.equal(doc.getElementById('notice').classList.contains('hidden'), false);
  assert.match(doc.getElementById('notice-text').textContent, /Drive’s trash/);
  assert.equal(doc.getElementById('notice-action').textContent, 'Open trash');
});

test('in Firefox the tab question also asks consent for browsing activity; elsewhere it does not', async () => {
  let ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  await script('popup.js');
  await settle(40);
  await globalThis.document.getElementById('save-all').onclick();
  assert.deepEqual(ctx.requested, { permissions: ['tabs'] }, 'Chromium is asked for the tabs permission only');

  ctx = installGlobals(page('popup.html'), { status: connected, rows: [] });
  globalThis.chrome.runtime.getBrowserInfo = async () => ({ name: 'Firefox' });
  try {
    await script('popup.js');
    await settle(40);
    await globalThis.document.getElementById('save-all').onclick();
    assert.deepEqual(ctx.requested, { permissions: ['tabs'], data_collection: ['browsingActivity'] });
  } finally {
    delete globalThis.chrome.runtime.getBrowserInfo;
  }
});

test('a new page is offered tags that fit it, without clicking into the tag box', async () => {
  const rows = [row('one', 'x #reading', { url: 'https://sample.example/other' }), row('two', '#work', { url: 'https://elsewhere.example/' })];
  installGlobals(page('popup.html'), { status: connected, rows });
  await script('popup.js');
  await settle(40);
  const doc = globalThis.document;
  const offers = () => doc.getElementById('tag-suggest').children.map((chip) => chip.textContent);

  assert.equal(doc.getElementById('tag-group').classList.contains('has-smart'), true, 'shown at once');
  assert.deepEqual(offers(), ['+ reading', '+ sample', '+ work'], 'same-site tag, site name, then other used tags');

  doc.getElementById('tag-suggest').children[0].onclick();
  assert.equal(doc.getElementById('tags').value, 'reading');
  assert.deepEqual(offers(), ['+ sample', '+ work']);
});

test('a page that is already saved gets no page suggestions pushed at it', async () => {
  const saved = row('sample', 'kept #reading', { url: 'https://sample.example/' });
  const ctx = installGlobals(page('popup.html'), { status: connected, rows: [saved] });
  ctx.savedState = true;
  await script('popup.js');
  await settle(40);
  assert.equal(globalThis.document.getElementById('tag-group').classList.contains('has-smart'), false);
});
