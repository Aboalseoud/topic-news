// Makes the local version: node local/build.mjs <output.html>
// Reads the topics and articles already collected in DATABASE_URL.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { closeDb, query } from '../lib/db.js';
import { channelLink } from '../lib/channels.js';
import { withOfficial } from '../lib/official.js';
import { specTable } from '../lib/specs.js';
import { ratedCycles } from './cycles.mjs';
import { linkRows, loadLinks } from './links.mjs';

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const plain = (file) => read(file).replace(/^export /gm, '');
// A file whose names would clash with others: only the given ones can be used, as Name.function.
const module = (file, name, names) => `const ${name} = (() => {\n${plain(file)}\nreturn { ${names.join(', ')} };\n})();`;

// Where the GitHub job keeps the articles it collected. The page reads new
// ones from here for websites that a browser can't read directly.
const COLLECTED = 'https://raw.githubusercontent.com/Aboalseoud/topic-news/main/articles.json';

// The same topic keeps the same id in every new file.
const topicId = (name) => crypto.createHash('sha256').update(name).digest('hex').slice(0, 10);

// Topics that were made on the page keep the id they have there.
const publicTopics = () => loadLinks(new URL('../links.json', import.meta.url)).topics;

// The rows read by the job, without the cars that were checked by hand.
export function automaticRows(dashboard) {
  const { checked, articles } = JSON.parse(read('../cars.json'));
  const byHand = new Set(Object.values(dashboard.sources).filter((s) => !s.aside).map((s) => s.url));
  const known = new Set(dashboard.rows.map((r) => `${r.model}|${r.year?.v}`.toLowerCase()));
  const sources = {};
  const cite = (c) => {
    const a = articles[c.s];
    const id = `a${topicId(c.s)}`;
    sources[id] = { url: c.s, name: SITE_NAMES[new URL(c.s).hostname.replace(/^www\./, '')] ?? new URL(c.s).hostname, date: a.date, title: a.title };
    c.s = id;
  };
  const rows = specTable(Object.entries(articles).map(([url, a]) => ({ url, ...a })))
    .filter((r) => !known.has(`${r.model}|${r.year.v}`.toLowerCase()) && !r.from.some((url) => byHand.has(url)));
  for (const row of rows) for (const c of Object.values(row)) if (c?.s) cite(c);
  // The tables on the carmakers' own sites come before the articles.
  const official = JSON.parse(read('../official.json'));
  const all = withOfficial(official, rows);
  // The type of a car is the same for all its trims and years.
  const types = new Map(rows.filter((r) => r.body).map((r) => [`${r.company}|${r.model}`, r.body]));
  for (const row of all) if (!row.body && types.has(`${row.company}|${row.model}`)) row.body = { ...types.get(`${row.company}|${row.model}`) };
  const facts = JSON.parse(read('../facts.json'));
  addFacts(all, facts);
  for (const row of all) row.cycles ??= ratedCycles(`${row.chem?.q ?? ''} ${row.cellmaker?.q ?? ''}`, row.powertype?.v);
  for (const row of all) for (const key of ['from', 'yuan', 'rate']) delete row[key];
  // The links that people added on the page.
  const links = loadLinks(new URL('../links.json', import.meta.url));
  const added = linkRows(links, [...dashboard.rows, ...all]);
  all.push(...added.rows);
  const used = new Set(all.flatMap((r) => Object.values(r).flatMap((c) => [c?.s, c?.also?.s])));
  // The carmakers' main websites, offered as a source even before a value uses them.
  const websites = Object.fromEntries(JSON.parse(read('../websites.json')).map(({ company, url }) => [`w${topicId(company)}`, { url, name: `${company} official website`, official: company, website: true }]));
  const topics = JSON.parse(read('../topics.json'));
  const jobHas = {
    siteTopics: topics.map((t) => topicId(t.name)),
    topics: Object.fromEntries(Object.entries(links.topics).map(([id, t]) => [id, t.at])),
    links: Object.fromEntries(Object.entries(links.pages).filter(([, p]) => p.at).map(([url, { at, rows: found = [], error, article }]) => [url, { at, cars: found.length, ...(error && { error }), ...(article && { article }) }])),
    news: [...new Set([...(topics.find((t) => t.name === dashboard.topic)?.websites ?? []).filter((url) => !channelLink(url)), ...(links.news[dashboard.topic] ?? [])])],
    channels: [...new Set([...JSON.parse(read('../channels.json')), ...topics.flatMap((t) => t.websites), ...links.channels].map(channelLink).filter(Boolean))],
  };
  return { updated: checked, ...jobHas, official: Object.values(official.sources).reduce((last, x) => (x.official && x.date > last ? x.date : last), official.checked), rows: all, sources: Object.fromEntries(Object.entries(websites).concat(Object.entries({ ...sources, ...facts.sources, ...official.sources, ...added.sources }).filter(([id]) => used.has(id)))) };
}
// facts.json: what was looked up by hand for a whole model, such as its body
// type. It fills gaps, and only replaces a value that it marks with "fix".
// "when" keeps a fact to one powertrain or to one size of battery (kWh).
export function addFacts(rows, facts) {
  for (const { company, models, year, fix, when, ...cells } of facts.cells) {
    for (const row of rows) {
      if (row.company !== company || !models.includes(row.model) || (year && row.year?.v !== year)) continue;
      if ((when?.fuel && row.powertype?.v?.split(',')[0] !== when.fuel) || (when?.battery && !(row.battery?.v >= when.battery[0] && row.battery.v <= when.battery[1]))) continue;
      for (const [key, cell] of Object.entries(cells)) if (fix ? !row.site : row[key]?.v == null) row[key] = { ...cell };
    }
  }
}
// The PDF reader (pdf.js), which the page only loads when someone adds a PDF.
const PDF_READER = 'https://aboalseoud.github.io/topic-news/pdf/';
const SITE_NAMES = { 'cnevpost.com': 'CnEVPost', 'carnewschina.com': 'CarNewsChina' };

export async function writeHtml(file, collectedFile) {
const topics = await query('SELECT * FROM topics ORDER BY id');
const sites = await query('SELECT * FROM sites ORDER BY id');
const articles = await query(`
  SELECT * FROM (
    SELECT *, row_number() OVER (PARTITION BY topic_id, matched IS NULL ORDER BY published_at DESC NULLS LAST) AS n FROM articles WHERE title <> ''
  ) a WHERE matched IS NOT NULL OR n <= 200 ORDER BY published_at DESC NULLS LAST`);

// The YouTube channels of each topic. They are read by videos.mjs, not as websites.
const shared = publicTopics();
const idOf = (name) => Object.keys(shared).find((id) => shared[id].name === name) ?? topicId(name);
const channels = new Map([...JSON.parse(read('../topics.json')), ...Object.values(shared)].map((t) => [t.name, [...new Set(t.websites.map(channelLink).filter(Boolean))]]));
const dashboard = JSON.parse(read('../dashboard.json'));
const data = {
  id: 'main',
  source: COLLECTED,
  dashboard,
  auto: automaticRows(dashboard),
  topics: topics.map((t) => ({
    id: idOf(t.name), name: t.name, ...(shared[idOf(t.name)] && { shared: true, sharedAt: shared[idOf(t.name)].at }), must: t.must_terms, any: t.any_terms, exclude: t.exclude_terms, sort: t.sort,
    checkedAt: null,
    sites: [...sites.filter((s) => s.topic_id === t.id).map((s) => s.url), ...(channels.get(t.name) ?? [])],
    status: Object.fromEntries(sites.filter((s) => s.topic_id === t.id).map((s) => [s.url, { at: s.checked_at ? s.checked_at.getTime() : null }])),
  })),
  articles: articles.map((a) => ({ topic: idOf(topics.find((t) => t.id === a.topic_id).name), url: a.url, title: a.title, excerpt: a.excerpt, date: a.published_at?.toISOString() ?? null, blocks: a.blocks ?? [] })),
};

let css = `${read('../app/globals.css')}
.tabs button { min-height: 2.75rem; padding: 0; border: 0; border-bottom: 3px solid transparent; background: none; color: var(--soft); font: inherit; cursor: pointer; }
.tabs button[aria-pressed="true"] { color: var(--ink); font-weight: 600; border-color: var(--accent); }
`;
css += `
::placeholder { color: var(--soft); opacity: .75; font-style: italic; }
.wide { max-width: 90rem; }
.picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .75rem; margin: 1rem 0; }
.picks label { display: grid; gap: .25rem; font-size: .9rem; font-weight: 600; }
.costs summary { min-height: 2.75rem; display: flex; align-items: center; color: var(--accent); cursor: pointer; }
.sheet { overflow: auto; max-height: 80vh; border: 1px solid var(--line); border-radius: .5rem; }
.sheet table { border-collapse: separate; border-spacing: 0; font-size: .92rem; font-variant-numeric: tabular-nums; }
.sheet th, .sheet td { min-width: 6.5rem; max-width: 15rem; padding: .6rem .7rem; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top; overflow-wrap: normal; }
.sheet thead th { position: sticky; top: 0; z-index: 1; background: var(--field); line-height: 1.3; }
.sheet .pin { position: sticky; inset-inline-start: 0; z-index: 2; min-width: 8.5rem; max-width: 8.5rem; background: var(--field); border-inline-end: 1px solid var(--line); }
.sheet thead .pin { z-index: 3; }
.sheet .head { display: flex; justify-content: space-between; gap: .4rem; }
.arrows { display: inline-flex; flex-shrink: 0; }
.arrow { width: 1.75rem; height: 1.75rem; padding: 0; border: 0; border-radius: .3rem; background: none; color: var(--soft); font-size: .8rem; cursor: pointer; }
.arrow[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
.pick, .chip { min-height: 2.25rem; padding: .2rem .7rem; border: 1px solid var(--soft); border-radius: .4rem; background: var(--field); color: var(--ink); font: inherit; font-size: .9rem; font-weight: 400; white-space: nowrap; cursor: pointer; }
.sheet th .pick { margin-top: .4rem; }
.pick.on, .chip { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.quick { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .75rem 0; }
.quick .pick, .quick .chip { min-height: 2.75rem; }
.quick .chip { white-space: normal; text-align: start; }
.limits { display: flex; gap: .3rem; margin-top: .4rem; }
.limits input { width: 5.2rem; padding: .3rem .4rem; }
.choices { width: min(24rem, calc(100vw - 2rem)); max-height: 85vh; padding: 1rem; border: 1px solid var(--line); border-radius: .6rem; background: var(--bg); color: var(--ink); }
.choices[open]:has(> .checklist) { display: flex; flex-direction: column; }
.choices::backdrop { background: rgb(0 0 0 / .45); }
.choices h2 { margin: 0 0 .5rem; }
.check.all { border-bottom: 1px solid var(--line); font-weight: 600; }
.checklist { min-height: 8rem; max-height: 50vh; overflow: auto; margin: .5rem 0; }
.check { display: flex; align-items: center; gap: .6rem; min-height: 2.75rem; }
.check[hidden] { display: none; }
.check small { display: block; color: var(--soft); }
.check input { width: 1.25rem; height: 1.25rem; flex-shrink: 0; accent-color: var(--accent); }
.sheet .small { display: block; min-height: 1.75rem; font-size: .85rem; }
.sheet .num .small { margin-inline-start: auto; }
.sheet .num { text-align: end; }
.sheet .long { min-width: 17rem; max-width: 17rem; }
.sheet .total { font-weight: 700; }
.dashboard { margin-top: 1rem; }
@media (max-width: 30rem) { .tabs { gap: 0 1rem; font-size: .92rem; } }
.sheet small { display: block; color: var(--soft); font-weight: 400; }
.sheet .details { max-width: 16rem; overflow-wrap: anywhere; white-space: normal; }
.sheet .none { color: var(--soft); }
.sheet .edit { display: inline-flex; align-items: center; min-height: 2.75rem; font-weight: 400; }
.actions { display: flex; flex-wrap: wrap; gap: .75rem; margin: 1rem 0; }
.field { display: grid; gap: .4rem; margin: 0; padding: 0 0 1rem; border: 0; border-bottom: 1px solid var(--line); }
.field .field { padding: 0; border: 0; }
.field[hidden] { display: none; }
.field .pair { display: grid; grid-template-columns: 1fr 6rem; gap: .5rem; }
.chips { list-style: none; margin: 0; padding: 0; }
.chips li { display: flex; align-items: center; justify-content: space-between; gap: .75rem; font-size: .92rem; }
.field > select { font-size: .92rem; }
.adder { display: grid; gap: .75rem; padding: 1rem; border: 1px solid var(--line); border-radius: .5rem; }
.adder label { display: grid; gap: .3rem; font-weight: 600; }
.sourcelist li { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .6rem 0; }
.sourcelist span, .sourcelist a { display: block; }
[hidden] { display: none !important; }
.pdfs { margin: 2rem 0; }
.trimcard { margin: 0; padding: 1rem; border: 1px solid var(--line); border-radius: .5rem; display: grid; gap: 1rem; min-width: 0; }
.trimcard legend { font-weight: 700; padding: 0 .4rem; }
.form label.check:not([hidden]) { display: flex; }
.found { list-style: none; margin: 0; padding: 0; }
.found li { display: grid; grid-template-columns: 14rem 1fr; gap: .25rem 1rem; padding: .6rem 0; border-top: 1px solid var(--line); }
.found li > div { display: grid; gap: .25rem; min-width: 0; }
.found .missing .check span { color: var(--soft); }
.onlyfound .missing { display: none; }
.found .pair { display: grid; grid-template-columns: 1fr 6rem; gap: .5rem; }
.found .hint { overflow-wrap: anywhere; font-weight: 400; }
@media (max-width: 40rem) { .found li { grid-template-columns: 1fr; } }
.video { grid-template-columns: 12rem 1fr; gap: 1rem; align-items: start; }
.video .about { display: grid; gap: .25rem; min-width: 0; }
.still { position: relative; }
.still img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; border-radius: .4rem; background: var(--line); }
.still .time { position: absolute; inset-inline-end: .35rem; bottom: .35rem; padding: 0 .35rem; border-radius: .25rem; background: #000c; color: #fff; font-size: .85rem; font-variant-numeric: tabular-nums; }
.video .excerpt { -webkit-line-clamp: 3; }
.description { white-space: pre-line; overflow-wrap: anywhere; }
.player { aspect-ratio: 16 / 9; margin: 1rem 0; }
.player iframe { width: 100%; height: 100%; border: 0; border-radius: .5rem; background: #000; }
@media (max-width: 40rem) { .video { grid-template-columns: 1fr; gap: .5rem; } }
.sheet .end td { color: var(--soft); }
.plain { padding-inline-start: 1.1rem; }
.plain li { margin: .5rem 0; }
`;
const script = `(() => {\n'use strict';\n${read('older.js')}\n${plain('../lib/match.js')}\n${plain('../lib/blocks.js')}\n${read('dashboard.js')}\n${module('../lib/official.js', 'Official', ['officialCells', 'powertrain', 'trimInLatin'])}\n${module('../lib/specs.js', 'Specs', ['isLaunch', 'readSpecs', 'specTable'])}\n${module('../lib/pdfspecs.js', 'PdfSpecs', ['pdfSpecs', 'pageCells', 'unknownGlyphs', 'drawnMarks', 'carIn'])}\n${module('../lib/channels.js', 'Channels', ['isYouTube', 'channelLink', 'duration'])}\n${module('../lib/youtube.js', 'YouTube', ['KEEP', 'readChannel'])}\n${read('dashboard-edit.js')}\n${read('pdf.js')}\n${read('app.js').replace('// ---- screens ----', () => `${read('videos.js')}\n${read('added.js')}\n// ---- screens ----`)}\n})();`;
if (/<\/script/i.test(script)) throw new Error('The script must not contain a closing script tag');
new Function(script); // Only reads it: a mistake in the code stops here, and the old page stays.

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; connect-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline' ${PDF_READER}; worker-src blob: ${PDF_READER}; frame-src https://www.youtube.com; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<title>Topic News</title>
<style>${css}</style>
</head>
<body>
<main id="app"></main>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>${script}</script>
</body>
</html>
`;
fs.writeFileSync(file, html);
if (collectedFile) fs.writeFileSync(collectedFile, JSON.stringify(data));
console.log(`${file}: ${articles.length} articles, ${Math.round(html.length / 1024)} KB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeHtml(process.argv[2]);
  await closeDb();
}
