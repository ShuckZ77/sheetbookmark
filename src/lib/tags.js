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

// --- Smart suggestions: no AI, nothing leaves the device --------------------------------

/** A small table of well-known sites and the tag most people would give them. */
const SITE_TAGS = {
  'github.com': 'code', 'gitlab.com': 'code', 'stackoverflow.com': 'code', 'npmjs.com': 'code', 'developer.mozilla.org': 'code',
  'youtube.com': 'video', 'vimeo.com': 'video', 'netflix.com': 'video',
  'wikipedia.org': 'reference', 'arxiv.org': 'research', 'scholar.google.com': 'research',
  'medium.com': 'reading', 'substack.com': 'reading',
  'amazon.com': 'shopping', 'ebay.com': 'shopping', 'etsy.com': 'shopping', 'flipkart.com': 'shopping',
  'booking.com': 'travel', 'airbnb.com': 'travel', 'tripadvisor.com': 'travel', 'skyscanner.com': 'travel',
  'linkedin.com': 'work', 'indeed.com': 'jobs',
  'reddit.com': 'discussion', 'news.ycombinator.com': 'tech',
  'x.com': 'social', 'twitter.com': 'social', 'instagram.com': 'social', 'facebook.com': 'social',
  'figma.com': 'design', 'dribbble.com': 'design',
  'spotify.com': 'music', 'soundcloud.com': 'music', 'imdb.com': 'movies',
  'coursera.org': 'learning', 'udemy.com': 'learning', 'khanacademy.org': 'learning',
  'docs.google.com': 'docs', 'notion.so': 'notes',
};

const TWO_PART_ENDINGS = /\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** "docs.github.com" → "github", "news.bbc.co.uk" → "bbc". Empty for addresses with no usable name. */
export function siteNameOf(url) {
  const host = hostOf(url);
  if (!host || !host.includes('.') || /^[\d.:]+$/.test(host)) return '';
  const labels = host.split('.');
  const name = labels[labels.length - (TWO_PART_ENDINGS.test(host) ? 3 : 2)] ?? '';
  return name.length >= 3 && WHOLE_TAG.test(name) ? name : '';
}

/**
 * Tags worth offering for a page that is about to be saved, best first:
 *   1. tags the user already gave to other links from the same site,
 *   2. the user's own tags that appear as a word in this page's title or address,
 *   3. a common tag for a well-known site,
 *   4. the site's own name.
 * It works only from the user's saved rows and a fixed table: no AI, no network.
 */
export function suggestTags({ url, title = '', rows = [], limit = 4 }) {
  const host = hostOf(url);
  const site = siteNameOf(url);
  if (!host) return [];
  const picks = [];
  const add = (tag) => {
    if (tag && !picks.includes(tag)) picks.push(tag);
  };

  // 1. Same site: by how often the user used each tag there.
  const here = new Map();
  for (const row of rows) {
    const other = hostOf(row.url);
    if (!other || (other !== host && siteNameOf(row.url) !== site)) continue;
    for (const tag of tagsOf(row.note)) if (!/^tabs-\d{4}-\d{2}-\d{2}$/.test(tag)) here.set(tag, (here.get(tag) ?? 0) + 1);
  }
  [...here].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).forEach(([tag]) => add(tag));

  // 2. The user's own tags that this page mentions.
  const words = new Set(`${title} ${url}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3));
  for (const tag of topTags(rows, 200)) if (words.has(tag)) add(tag);

  // 3. A well-known site.
  const known = Object.keys(SITE_TAGS).find((domain) => host === domain || host.endsWith(`.${domain}`));
  if (known) add(SITE_TAGS[known]);

  // 4. The site's own name.
  add(site);

  return picks.slice(0, limit);
}
