/**
 * Tags live INSIDE the note as #words, so the sheet's columns never change and a tag
 * typed by hand in Google Sheets works exactly like one added from the popup.
 */
const WORD = String.raw`[\p{L}\p{N}][\p{L}\p{N}_-]*`;
const ANY_TAG = new RegExp(`(?:^|\\s)#(${WORD})`, 'gu');
const LAST_TAG = new RegExp(`^(.*?)(?:^|\\s)#(${WORD})$`, 'su');
const WHOLE_TAG = new RegExp(`^${WORD}$`, 'u');

const unique = (list) => [...new Set(list)];

/** Every tag in a note, lower-cased, wherever it appears. */
export const tagsOf = (note) => unique([...String(note ?? '').matchAll(ANY_TAG)].map((match) => match[1].toLowerCase()));

export const hasTag = (note, tag) => tagsOf(note).includes(String(tag).toLowerCase());

/** Splits a stored note into its text and the run of #tags at its end (for the two boxes). */
export function splitNote(note) {
  let text = String(note ?? '').trim();
  const tags = [];
  for (let match = text.match(LAST_TAG); match; match = text.match(LAST_TAG)) {
    tags.unshift(match[2].toLowerCase());
    text = match[1].trimEnd();
  }
  return { text, tags: unique(tags) };
}

/** What the user typed in the tag box → clean tag names. Accepts spaces, commas and a leading #. */
export const parseTagInput = (value) =>
  unique(
    String(value ?? '')
      .split(/[\s,]+/)
      .map((tag) => tag.replace(/^#+/, '').toLowerCase())
      .filter((tag) => WHOLE_TAG.test(tag)),
  );

/** Text + tags → the single note that is stored. Tags are never cut off; long text is. */
export function joinNote(text, tags = [], max = 500) {
  const body = String(text ?? '').trim();
  const suffix = tags.map((tag) => `#${tag}`).join(' ');
  if (!suffix) return body.slice(0, max);
  const room = max - suffix.length - 1;
  const kept = room > 0 ? body.slice(0, room).trimEnd() : '';
  return (kept ? `${kept} ${suffix}` : suffix).slice(0, max);
}

/** A note in the exact form joinNote would store it, for "did anything change?" checks. */
export const canonicalNote = (note) => {
  const { text, tags } = splitNote(note);
  return joinNote(text, tags);
};

/** The most-used tags across rows, most frequent first. */
export function topTags(rows, limit = 8) {
  const counts = new Map();
  for (const row of rows) for (const tag of tagsOf(row.note)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag);
}
