// The daily job: node local/update.mjs <topic-news.html> <articles.json>
// Starts from the articles in the existing file, checks every website in
// topics.json, and writes the file again. Needs an empty Postgres database.
import fs from 'node:fs';
import { closeDb, query } from '../lib/db.js';
import { saveTopic } from '../lib/topics.js';
import { headlineMatches, matchArticle } from '../lib/match.js';
import { blocksText } from '../lib/blocks.js';
import { refreshTopic } from '../lib/refresh.js';
import { writeHtml } from './build.mjs';
import { readCars } from './cars.mjs';

const file = process.argv[2];
const wanted = JSON.parse(fs.readFileSync(new URL('../topics.json', import.meta.url), 'utf8'));
const old = fs.existsSync(file)
  ? JSON.parse(fs.readFileSync(file, 'utf8').match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1])
  : { topics: [], articles: [] };

const [{ count }] = await query('SELECT count(*)::int FROM articles');
if (count) throw new Error('This job needs an empty database');
await query('DELETE FROM topics');

const host = (url) => new URL(url).hostname.replace(/^www\./, '');
let failed = 0;
for (const t of wanted) {
  const lines = (v) => (v ?? []).join('\n');
  const id = await saveTopic(null, { name: t.name, sites: lines(t.websites), must: lines(t.must_include), any: lines(t.include_any), exclude: lines(t.exclude), sort: t.order });
  const [topic] = await query('SELECT * FROM topics WHERE id = $1', [id]);
  const sites = await query('SELECT * FROM sites WHERE topic_id = $1', [id]);
  const before = old.topics.find((o) => o.name === topic.name);
  for (const a of before ? old.articles.filter((x) => x.topic === before.id) : []) {
    const site = sites.find((s) => host(s.url) === host(a.url));
    if (!site) continue;
    const text = blocksText(a.blocks);
    await query(`
      INSERT INTO articles (topic_id, site_id, url, title, excerpt, blocks, text, published_at, matched, in_headline)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
    [id, site.id, a.url, a.title, a.excerpt, text ? JSON.stringify(a.blocks) : null, text, a.date, matchArticle(topic, { ...a, text }), headlineMatches(topic, a.title)]);
  }
  await refreshTopic(id);
  for (const s of await query('SELECT * FROM sites WHERE topic_id = $1 ORDER BY id', [id])) {
    const [n] = await query('SELECT count(*)::int AS found, count(matched)::int AS matched FROM articles WHERE site_id = $1', [s.id]);
    console.log(`${topic.name} | ${s.url} | ${s.error ?? `read through its ${s.method}`} | ${n.matched} matching of ${n.found}`);
    if (s.error) {
      failed++;
      // Show when the kept articles were really saved, not the time of this attempt.
      const at = before?.status[s.url]?.at;
      await query('UPDATE sites SET checked_at = $2 WHERE id = $1', [s.id, at ? new Date(at) : null]);
    }
  }
}
await readCars(wanted.flatMap((t) => t.websites));
await writeHtml(file, process.argv[3]);
await closeDb();
if (failed) console.log(`::warning::${failed} website(s) could not be read. Their earlier articles were kept.`);
