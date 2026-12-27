import { normalizeUrl } from './store.js';
import { hasTag } from './tags.js';

/** One rule for the popup and the address bar: every word must match; "#tag" matches that tag exactly. */
export function matchesQuery(row, query) {
  const terms = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = `${row.title} ${row.url} ${row.note} ${row.folder}`.toLowerCase();
  return terms.every((term) => (term.length > 1 && term.startsWith('#') ? hasTag(row.note, term.slice(1)) : haystack.includes(term)));
}

/** Newest matches first, one per page even when several browsers saved it. */
export function searchRows(rows, query, limit = 6) {
  const newestFirst = (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0);
  const seen = new Set();
  const found = [];
  for (const row of [...rows].sort(newestFirst)) {
    if (!row.url || !matchesQuery(row, query)) continue;
    const key = normalizeUrl(row.url);
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(row);
    if (found.length >= limit) break;
  }
  return found;
}
