/** Tags are plain #words inside the note; these helpers are the only code that reads or writes them. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalNote, hasTag, joinNote, parseTagInput, splitNote, tagsOf, topTags } from '../src/lib/tags.js';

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
