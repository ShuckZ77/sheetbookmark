const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const APPEND_CHUNK = 500;

/**
 * Column contract: a STABLE CORE (A–I) that never changes order, then extension columns
 * appended strictly at the tail — new features may only ever add columns after the last
 * one, never insert in the middle. Sparse optional data therefore clusters at the right
 * edge of the sheet instead of punching holes through the readable core.
 */
export const COLUMNS = [
  'timestamp', 'id', 'folder', 'browser', 'profile', 'os', 'source', 'title', 'url',
  'note',
];

/** 0 → A, 25 → Z, 26 → AA: users may add columns well past the ones this extension writes. */
const colLetter = (index) => {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
};

/** Header row plus every data row, wide enough for columns the user has added. */
const READ_RANGE = 'A1:ZZ';

export class SheetsError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SheetsError';
    this.status = status;
  }
}

/** A tab whose header row no longer names every column this extension needs. */
export class SchemaError extends Error {
  constructor(tab, missing = []) {
    super(
      `The tab “${tab}” no longer has the column${missing.length === 1 ? '' : 's'} SheetBookmark needs` +
        `${missing.length ? ` (${missing.join(', ')})` : ''}. ` +
        'Put that header back in row 1, or delete the tab and reconnect.',
    );
    this.name = 'SchemaError';
  }
}

/**
 * Where each column sits in ONE tab, read from its header row. Rows are written and read
 * by header name, never by fixed position, so a user can move columns or add their own
 * (status, rating…) without a later save landing in the wrong cells.
 */
export function layoutOf(header, tab = '') {
  const cells = (header ?? []).map((cell) => String(cell ?? '').trim().toLowerCase());
  const index = {};
  const missing = [];
  for (const column of COLUMNS) {
    const at = cells.indexOf(column);
    if (at === -1) missing.push(column);
    else index[column] = at;
  }
  if (missing.length) throw new SchemaError(tab, missing);
  return { index, width: Math.max(cells.length, COLUMNS.length) };
}

export const STANDARD_LAYOUT = layoutOf(COLUMNS);

async function request(token, url, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new SheetsError(`Sheets API ${response.status}: ${body.slice(0, 300)}`, response.status);
  }
  return response.status === 204 ? null : response.json();
}

const quoteTab = (tab) => `'${tab.replace(/'/g, "''")}'`;
const range = (tab, a1) => encodeURIComponent(`${quoteTab(tab)}!${a1}`);

/** Sheets rejects []*?:/\ in tab titles and caps length; profile labels become tab names. */
export function sanitizeTabTitle(label) {
  const cleaned = (label ?? '')
    .replace(/[[\]*?:/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'My browser';
}

/**
 * Every spreadsheet this app can list. Under drive.file the listing can ONLY contain
 * files the app itself created, so no name filter is needed — which is what makes sheet
 * reuse survive the user renaming or moving it. Newest-modified first.
 */
export async function findAppSheets(token) {
  const query = encodeURIComponent(`mimeType='${SHEET_MIME}' and trashed=false`);
  const data = await request(
    token,
    `${DRIVE}/files?q=${query}&spaces=drive&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime)&pageSize=25`,
  );
  return data.files ?? [];
}

/** True if the id still points at a live (non-trashed) file this app can reach. */
export async function sheetExists(token, sheetId) {
  try {
    const file = await request(token, `${DRIVE}/files/${sheetId}?fields=id,trashed`);
    return Boolean(file.id) && !file.trashed;
  } catch (error) {
    if (error instanceof SheetsError && (error.status === 404 || error.status === 403)) return false;
    throw error;
  }
}

/** Tabs are tracked by numeric id, not title, so users can rename them freely in Sheets. */
export async function listTabs(token, sheetId) {
  const meta = await request(token, `${BASE}/${sheetId}?fields=sheets.properties`);
  return (meta.sheets ?? []).map((sheet) => ({
    tabId: sheet.properties.sheetId,
    title: sheet.properties.title,
  }));
}

async function readHeader(token, sheetId, title) {
  const data = await request(token, `${BASE}/${sheetId}/values/${range(title, '1:1')}`);
  return data.values?.[0] ?? [];
}

/**
 * This tab's layout. An empty tab (new, or its header row was cleared) gets the standard
 * header; a tab missing a needed column is refused rather than written into blindly.
 */
export async function ensureLayout(token, sheetId, title) {
  const header = await readHeader(token, sheetId, title);
  if (!header.some((cell) => String(cell ?? '').trim())) {
    await request(token, `${BASE}/${sheetId}/values/${range(title, 'A1')}?valueInputOption=RAW`, {
      method: 'PUT',
      body: JSON.stringify({ values: [COLUMNS] }),
    });
    return STANDARD_LAYOUT;
  }
  return layoutOf(header, title);
}

/** Creates the spreadsheet with this install's tab already present. */
export async function createSheet(token, name, tabTitle) {
  const created = await request(token, BASE, {
    method: 'POST',
    body: JSON.stringify({ properties: { title: name }, sheets: [{ properties: { title: tabTitle } }] }),
  });
  const sheetId = created.spreadsheetId;
  const tabId = created.sheets?.[0]?.properties?.sheetId ?? 0;
  await ensureLayout(token, sheetId, tabTitle);
  return { sheetId, tabId, title: tabTitle };
}

/**
 * Adopts the tab with this title if one exists (a reinstall on the same browser), or
 * creates it. Returns the numeric tab id that all later writes key on.
 */
export async function ensureOwnTab(token, sheetId, title) {
  const tabs = await listTabs(token, sheetId);
  const existing = tabs.find((tab) => tab.title === title);
  if (existing) {
    await ensureLayout(token, sheetId, existing.title);
    return existing;
  }

  const reply = await request(token, `${BASE}/${sheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
  });
  const props = reply.replies?.[0]?.addSheet?.properties ?? {};
  await ensureLayout(token, sheetId, title);
  return { tabId: props.sheetId ?? 0, title };
}

/** Renames a tab by its numeric id, which is what every later write keys on. */
export async function renameTab(token, sheetId, tabId, title) {
  await request(token, `${BASE}/${sheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [{ updateSheetProperties: { properties: { sheetId: tabId, title }, fields: 'title' } }],
    }),
  });
}

/** The current title of a tab, or null if the user deleted it. */
export async function resolveTabTitle(token, sheetId, tabId) {
  const tabs = await listTabs(token, sheetId);
  return tabs.find((tab) => tab.tabId === tabId)?.title ?? null;
}

function toValues(row, layout) {
  const cells = Array(layout.width).fill('');
  for (const column of COLUMNS) cells[layout.index[column]] = row[column] ?? '';
  return cells;
}

/**
 * valueInputOption is RAW rather than USER_ENTERED so that a page title beginning
 * with `=` is stored as text instead of being evaluated as a spreadsheet formula.
 */
export async function appendRows(token, sheetId, tab, rows, layout = STANDARD_LAYOUT) {
  const columns = `A:${colLetter(layout.width - 1)}`;
  for (let offset = 0; offset < rows.length; offset += APPEND_CHUNK) {
    const chunk = rows.slice(offset, offset + APPEND_CHUNK).map((row) => toValues(row, layout));
    await request(
      token,
      `${BASE}/${sheetId}/values/${range(tab, columns)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { method: 'POST', body: JSON.stringify({ values: chunk }) },
    );
  }
}

/** Header + rows → row objects. A tab without this extension's header simply has no rows. */
function rowsFrom(values) {
  const [header, ...lines] = values ?? [];
  let layout;
  try {
    layout = layoutOf(header);
  } catch {
    return [];
  }
  return lines.map((cells) => Object.fromEntries(COLUMNS.map((column) => [column, cells[layout.index[column]] ?? ''])));
}

/** Rows of a single tab. */
export async function readTabRows(token, sheetId, tab) {
  const data = await request(token, `${BASE}/${sheetId}/values/${range(tab, READ_RANGE)}?majorDimension=ROWS`);
  return rowsFrom(data.values);
}

/**
 * Locates a row by its immutable id, surviving the user sorting or deleting rows and
 * moving columns. Returns the 1-based row number and the address of its note cell, or null.
 */
export async function locateRow(token, sheetId, tab, id) {
  const layout = layoutOf(await readHeader(token, sheetId, tab), tab);
  const column = colLetter(layout.index.id);
  const data = await request(token, `${BASE}/${sheetId}/values/${range(tab, `${column}2:${column}`)}?majorDimension=ROWS`);
  const index = (data.values ?? []).findIndex((cells) => cells[0] === id);
  if (index === -1) return null;
  const rowNumber = index + 2; // +1 for the header, +1 for 1-based rows
  return { rowNumber, noteCell: `${colLetter(layout.index.note)}${rowNumber}` };
}

/** Rewrites exactly one note cell. RAW, so a note starting with `=` stays text. */
export async function updateNoteCell(token, sheetId, tab, noteCell, note) {
  await request(token, `${BASE}/${sheetId}/values/${range(tab, noteCell)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [[note]] }),
  });
}

/**
 * Every tab's rows in two calls (metadata + batchGet), so the popup can show the union
 * of all browsers and the importer can tell foreign tabs from this install's own.
 */
export async function readAllTabs(token, sheetId) {
  const tabs = await listTabs(token, sheetId);
  if (!tabs.length) return [];

  const ranges = tabs.map((tab) => `ranges=${range(tab.title, READ_RANGE)}`).join('&');
  const data = await request(token, `${BASE}/${sheetId}/values:batchGet?majorDimension=ROWS&${ranges}`);
  const valueRanges = data.valueRanges ?? [];

  return tabs.map((tab, index) => ({ ...tab, rows: rowsFrom(valueRanges[index]?.values) }));
}

/** True when the sheet sits in Drive's trash: still writable, but Google deletes it after 30 days. */
export async function isTrashed(token, sheetId) {
  try {
    const file = await request(token, `${DRIVE}/files/${sheetId}?fields=id,trashed`);
    return Boolean(file.trashed);
  } catch {
    return false; // unknown is not "trashed"; a missing sheet is handled elsewhere
  }
}
