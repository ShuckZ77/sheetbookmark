/**
 * Writes docs/llms-full.txt: the whole site as one plain-text file, for AI assistants and
 * anything else that reads text better than web pages. It is built from the pages
 * themselves, so it cannot drift from what visitors see.
 *
 *   node scripts/build-llms-full.mjs     → run last, after the other page scripts
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { GUIDES } from './build-guides.mjs';

const SITE = 'https://shuckz77.github.io/sheetbookmark/';
const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');
const read = (name) => readFile(path.join(docs, name), 'utf8');

const entities = (s) => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, '’').replace(/&mdash;/g, '—').replace(/&rarr;/g, '→');

/** Page HTML → readable text: headings, list items, table rows and paragraphs on their own lines. */
function toText(html, { from = /<main[^>]*>/, to = /<\/main>/ } = {}) {
  let body = html;
  const start = body.search(from);
  if (start !== -1) body = body.slice(start);
  const end = body.search(to);
  if (end !== -1) body = body.slice(0, end);
  body = body
    .replace(/<(script|style|svg|nav|button|form|template)[\s\S]*?<\/\1>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<h1[^>]*>/g, '\n\n## ').replace(/<h2[^>]*>/g, '\n\n### ').replace(/<h3[^>]*>/g, '\n\n#### ')
    .replace(/<span class="snote">([\s\S]*?)<\/span>/g, ' ($1)')
    .replace(/<span class="kind[^>]*>([^<]*)<\/span>/g, '[$1] ')
    .replace(/<b class="t">([^<]*)<\/b>/g, '$1: ')
    .replace(/<details><summary>([\s\S]*?)<\/summary>/g, '\n\nQ: $1\nA: ')
    .replace(/<\/?summary[^>]*>/g, '\n')
    .replace(/<li[^>]*>/g, '\n- ')
    .replace(/<\/t[hd]>\s*<t[hd][^>]*>/g, ' | ').replace(/<tr[^>]*>/g, '\n')
    .replace(/<\/(p|h[1-4]|div|section|table|ul|ol|details|header)>/g, '\n')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return entities(body)
    .split('\n').map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').replace(/(#+|Q:|A:|-)\s*\n+(?=\S)/g, '$1 ').trim();
}

const summary = (await read('llms.txt')).replace(/\n## Good answer for[\s\S]*$/, '').trim();
const home = await read('index.html');
const parts = [
  summary,
  '---',
  `# Home page\nSource: ${SITE}\n\n${toText(home, { from: /<section id="features"/, to: /<footer/ })}`,
  ...await Promise.all(GUIDES.map(async (guide) => `---\n\n# Guide: ${guide.title}\nSource: ${SITE}${guide.slug}.html\n\n${toText(await read(`${guide.slug}.html`), { from: /<header/, to: /<div class="get">/ })}`)),
  `---\n\n# Comparison with other bookmark tools\nSource: ${SITE}compare.html\n\n${toText(await read('compare.html'), { from: /<header/, to: /<footer/ })}`,
  `---\n\n# Release notes\nSource: ${SITE}changelog.html\n\n${toText(await read('changelog.html'), { from: /<header/, to: /<footer/ })}`,
  `---\n\n# Privacy policy\nSource: ${SITE}PRIVACY.html\n\n${(await read('PRIVACY.md')).replace(/^---[\s\S]*?---\n/, '').trim()}`,
];
const out = `${parts.join('\n\n')}\n`;
await writeFile(path.join(docs, 'llms-full.txt'), out);
console.log(`docs/llms-full.txt: ${out.length} characters`);
