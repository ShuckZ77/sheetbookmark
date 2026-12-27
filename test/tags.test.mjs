/** Tags are plain #words inside the note; these helpers are the only code that reads or writes them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalNote, hasTag, joinNote, parseTagInput, siteNameOf, splitNote, suggestTags, tagsOf, topTags } from '../src/lib/tags.js';

test('a stored note splits into its text and the tags at its end', () => {
  assert.deepEqual(splitNote('compare prices #travel #Lisbon'), { text: 'compare prices', tags: ['travel', 'lisbon'] });
  assert.deepEqual(splitNote('#work'), { text: '', tags: ['work'] });
  assert.deepEqual(splitNote('no tags here'), { text: 'no tags here', tags: [] });
  assert.deepEqual(splitNote(''), { text: '', tags: [] });
});

test('a # inside the text is not pulled out of it, and a URL fragment is not a tag', () => {
  assert.deepEqual(splitNote('issue #42 is fixed in the next build'), { text: 'issue #42 is fixed in the next build', tags: [] });
  assert.deepEqual(tagsOf('see example.com/page#section and #real'), ['real']);
  assert.deepEqual(splitNote('C# guide #dev'), { text: 'C# guide', tags: ['dev'] });
});

test('the tag box accepts spaces, commas, a leading # and any letters', () => {
  assert.deepEqual(parseTagInput('work, #Travel  work  résumé 日本'), ['work', 'travel', 'résumé', '日本']);
  assert.deepEqual(parseTagInput('  !!  # '), []);
});

test('text and tags join into one note, and splitting gives them back', () => {
  const note = joinNote('compare prices', ['travel', 'lisbon']);
  assert.equal(note, 'compare prices #travel #lisbon');
  assert.deepEqual(splitNote(note), { text: 'compare prices', tags: ['travel', 'lisbon'] });
  assert.equal(joinNote('', ['a']), '#a');
  assert.equal(joinNote('  just text  ', []), 'just text');
});

test('a long note is shortened but its tags are kept whole', () => {
  const note = joinNote('x'.repeat(600), ['keep']);
  assert.equal(note.length, 500);
  assert.ok(note.endsWith(' #keep'));
});

test('an unchanged note compares equal whatever the case of its tags', () => {
  assert.equal(canonicalNote('read later #Work'), joinNote('read later', ['work']));
});

test('tag lookups ignore case, and the most-used tags come first', () => {
  assert.equal(hasTag('a note #Work', 'work'), true);
  assert.equal(hasTag('homework', 'work'), false);
  const rows = [{ note: '#b #a' }, { note: 'x #a' }, { note: '#c' }, { note: '' }, {}];
  assert.deepEqual(topTags(rows), ['a', 'b', 'c']);
  assert.deepEqual(topTags(rows, 1), ['a']);
});

// --- Smart suggestions ------------------------------------------------------

test('the site name is read from the address, including two-part endings', () => {
  assert.equal(siteNameOf('https://docs.github.com/en/actions'), 'github');
  assert.equal(siteNameOf('https://www.bbc.co.uk/news'), 'bbc');
  assert.equal(siteNameOf('https://flights.example/lisbon'), 'flights');
  assert.equal(siteNameOf('http://192.168.1.10/admin'), '');
  assert.equal(siteNameOf('http://localhost:3000/'), '');
  assert.equal(siteNameOf('not a url'), '');
});

test('tags you used on the same site come first, most used first', () => {
  const rows = [
    { url: 'https://github.com/a/b', note: 'lib #code #rust' },
    { url: 'https://gist.github.com/x', note: '#code' },
    { url: 'https://other.example/', note: '#travel' },
  ];
  assert.deepEqual(suggestTags({ url: 'https://github.com/c/d', title: 'c/d: a tool', rows }), ['code', 'rust', 'github']);
});

test('your own tags that the page mentions are offered, then the well-known site tag and the site name', () => {
  const rows = [{ url: 'https://a.example/', note: '#travel' }, { url: 'https://b.example/', note: '#recipes #work' }];
  assert.deepEqual(
    suggestTags({ url: 'https://www.youtube.com/watch?v=1', title: 'Lisbon travel guide', rows }),
    ['travel', 'video', 'youtube'],
  );
  assert.deepEqual(suggestTags({ url: 'https://flights.example/lisbon', title: 'Lisbon flights', rows: [] }), ['flights']);
});

test('suggestions are capped, skip date tags from saved tab sets, and need a real address', () => {
  const rows = [{ url: 'https://shop.example/1', note: '#a1 #b2 #c3 #d4 #e5 #tabs-2026-12-27' }];
  const got = suggestTags({ url: 'https://shop.example/2', title: '', rows });
  assert.equal(got.length, 4);
  assert.equal(got.includes('tabs-2026-12-27'), false);
  assert.deepEqual(suggestTags({ url: 'chrome://settings', rows }), []);
  assert.deepEqual(suggestTags({ url: '', rows }), []);
});
