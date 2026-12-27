/**
 * Keeps docs/compare.html readable without JavaScript. Search engines and AI crawlers
 * mostly do not run scripts, and the comparison table is drawn by one — so this writes
 * the same data into the page as plain HTML (the script redraws it on load), and rebuilds
 * the FAQ structured data from the FAQ that is actually visible.
 *
 *   node scripts/prerender-compare.mjs     → run after editing COMP or either page's FAQ
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/compare.html');
let html = await readFile(file, 'utf8');

const source = html.match(/const COMP = (\{[\s\S]*?\n\});\n/)?.[1];
if (!source) throw new Error('COMP data not found in compare.html');
const COMP = new Function(`return ${source}`)();

const ORDER = ['us', 'floccus', 'raindrop', 'pocket', 'sync'];
const cell = (data, column) => {
  const classes = ['cell', `t-${data.t || 'm'}`, column === 'us' ? 'us' : ''].filter(Boolean).join(' ');
  return `<td class="${classes}">${data.v}${data.n ? `<span class="snote">${data.n}</span>` : ''}</td>`;
};
const rows = [
  `<tr class="names"><th class="feat">Feature</th>${ORDER.map((c) => `<th${c === 'us' ? ' class="us"' : ''}>${COMP.cols[c]}</th>`).join('')}</tr>`,
  ...COMP.rows.map((row) => `<tr><th class="feat">${row.label}</th>${ORDER.map((c) => cell(row[c], c)).join('')}</tr>`),
];
html = html.replace(/<!-- static:start -->[\s\S]*?<!-- static:end -->/, `<!-- static:start -->\n${rows.join('\n')}\n<!-- static:end -->`);

const text = (fragment) => fragment.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const faq = html.match(/<section id="faq">([\s\S]*?)<\/section>/)?.[1] ?? '';
const questions = [...faq.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(([, q, a]) => ({
  '@type': 'Question',
  name: text(q),
  acceptedAnswer: { '@type': 'Answer', text: text(a) },
}));
if (!questions.length) throw new Error('No FAQ entries found');
const data = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions });
html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">\n${data}\n</script>`);

await writeFile(file, html);

// The home page's FAQ gets the same treatment: structured data built from what is visible.
const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/index.html');
let homeHtml = await readFile(home, 'utf8');
const homeFaq = homeHtml.match(/<section id="faq"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';
const homeQuestions = [...homeFaq.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(([, q, a]) => ({
  '@type': 'Question',
  name: text(q),
  acceptedAnswer: { '@type': 'Answer', text: text(a) },
}));
if (!homeQuestions.length) throw new Error('No FAQ entries found on the home page');
const homeData = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: homeQuestions });
homeHtml = homeHtml.replace(
  /<!-- faq-ld:start -->[\s\S]*?<!-- faq-ld:end -->/,
  `<!-- faq-ld:start -->\n<script type="application/ld+json">\n${homeData}\n</script>\n<!-- faq-ld:end -->`,
);
await writeFile(home, homeHtml);
console.log(`Prerendered ${homeQuestions.length} FAQ entries into docs/index.html`);
console.log(`Prerendered ${COMP.rows.length} rows and ${questions.length} FAQ entries into docs/compare.html`);
