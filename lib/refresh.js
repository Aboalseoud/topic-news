import { query } from './db.js';
import { getTopic } from './topics.js';
import { headlineMatches, matchArticle, searchQueries } from './match.js';
import { latestArticles, searchArchive } from './sources.js';
import { extractArticle } from './extract.js';
import { getText } from './net.js';
import { robotsChecker } from './robots.js';

export const STALE_MINUTES = 30;
const PAGES_PER_CHECK = 120;
const MAX_ATTEMPTS = 3;

export const isStale = (topic) => !topic.checked_at || Date.now() - new Date(topic.checked_at) > STALE_MINUTES * 60e3;

async function storeItems(topic, site, items) {
  for (const item of items) {
    // A null "blocks" means the page still has to be read.
    await query(`
      INSERT INTO articles (topic_id, site_id, url, title, excerpt, blocks, text, published_at, matched, in_headline)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (topic_id, url) DO NOTHING`,
    [topic.id, site.id, item.url, item.title ?? '', item.excerpt ?? '', item.blocks ? JSON.stringify(item.blocks) : null, item.text ?? '', item.publishedAt ?? null, matchArticle(topic, item), headlineMatches(topic, item.title)]);
  }
}

async function checkSite(topic, site, robots) {
  try {
    const latest = await latestArticles(site, robots);
    await storeItems(topic, site, latest.items);

    // Look back through the archive once, and again when the keywords change.
    const queries = searchQueries(topic);
    const signature = JSON.stringify(queries);
    if (queries.length && site.searched_for !== signature) {
      await storeItems(topic, site, await searchArchive(site.url, topic, queries, robots));
    }
    await query('UPDATE sites SET feed_url=$2, method=$3, error=NULL, searched_for=$4, checked_at=now() WHERE id=$1', [site.id, latest.feedUrl, latest.method, signature]);
  } catch (err) {
    await query('UPDATE sites SET error=$2, checked_at=now() WHERE id=$1', [site.id, friendlyError(err)]);
  }
}

export function friendlyError(err) {
  if (err.status === 401 || err.status === 403 || err.status === 429) return 'The site blocks automated reading';
  if (err.name === 'TimeoutError') return 'The site took too long to answer';
  if (err.message === 'fetch failed') return 'The site could not be reached';
  return err.message.slice(0, 200);
}

async function readPage(topic, row, robots) {
  try {
    const page = await getText(row.url, { checkUrl: robots.check });
    const found = extractArticle(page.text, page.url);
    const article = {
      title: row.title || found.title,
      excerpt: row.excerpt || found.excerpt,
      text: found.text,
    };
    await query(`
      UPDATE articles SET title=$2, excerpt=$3, image=$4, blocks=$5, text=$6, published_at=COALESCE(published_at, $7),
        matched=$8, read_error=$9, in_headline=$10, attempts=attempts+1 WHERE id=$1`,
    [row.id, article.title, article.excerpt, found.image, JSON.stringify(found.blocks), found.text, found.publishedAt, matchArticle(topic, article), found.text ? null : 'No article text was found on the page', headlineMatches(topic, article.title)]);
  } catch (err) {
    await query('UPDATE articles SET read_error=$2, attempts=attempts+1 WHERE id=$1', [row.id, friendlyError(err)]);
  }
}

async function inParallel(items, count, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: count }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

// Checks every site of a topic. Returns false if a check is already running.
export async function refreshTopic(id) {
  const claimed = await query(`
    UPDATE topics SET checking_since = now()
    WHERE id = $1 AND (checking_since IS NULL OR checking_since < now() - interval '5 minutes') RETURNING id`, [id]);
  if (!claimed.length) return false;
  try {
    const topic = await getTopic(id);
    const robots = robotsChecker();
    await inParallel(topic.sites, 4, (site) => checkSite(topic, site, robots));
    // Likely matches first (an empty title came from an archive search), then
    // the newest. Stop in time for the host's limit.
    const pending = await query(`
      SELECT id, url, title, excerpt FROM articles
      WHERE topic_id = $1 AND blocks IS NULL AND attempts < $2
      ORDER BY (matched IS NULL AND title <> ''), published_at DESC NULLS LAST LIMIT $3`, [id, MAX_ATTEMPTS, PAGES_PER_CHECK]);
    const deadline = Date.now() + 150e3;
    await inParallel(pending, 4, async (row) => {
      if (Date.now() < deadline) await readPage(topic, row, robots);
    });
    await query('UPDATE topics SET checked_at = now() WHERE id = $1', [id]);
    return true;
  } finally {
    await query('UPDATE topics SET checking_since = NULL WHERE id = $1', [id]);
  }
}
