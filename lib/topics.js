import { query } from './db.js';
import { headlineMatches, matchArticle, parseTerms } from './match.js';
import { assertPublicUrl } from './net.js';

export const validId = (id) => (/^\d{1,9}$/.test(String(id)) ? Number(id) : null);

export const listTopics = () => query(`
  SELECT t.*, (SELECT count(*)::int FROM sites s WHERE s.topic_id = t.id) AS sites,
         (SELECT count(*)::int FROM articles a WHERE a.topic_id = t.id AND a.matched IS NOT NULL) AS matches
  FROM topics t ORDER BY t.name`);

export async function getTopic(id) {
  if (!validId(id)) return null;
  const [topic] = await query('SELECT * FROM topics WHERE id = $1', [validId(id)]);
  if (!topic) return null;
  topic.sites = await query('SELECT * FROM sites WHERE topic_id = $1 ORDER BY id', [topic.id]);
  return topic;
}

export async function countArticles(topic) {
  const [counts] = await query('SELECT count(*)::int AS "all", (count(*) FILTER (WHERE in_headline))::int AS headline FROM articles WHERE topic_id = $1 AND matched IS NOT NULL', [topic.id]);
  return counts;
}

export function listArticles(topic, { headlineOnly = false, limit = 200 } = {}) {
  const dir = topic.sort === 'oldest' ? 'ASC' : 'DESC';
  return query(`
    SELECT id, url, title, excerpt, image, published_at, matched, text <> '' AS readable
    FROM articles WHERE topic_id = $1 AND matched IS NOT NULL AND (in_headline OR NOT $3)
    ORDER BY published_at ${dir} NULLS LAST, id ${dir} LIMIT $2`, [topic.id, limit, headlineOnly]);
}

export async function getArticle(id) {
  if (!validId(id)) return null;
  const [article] = await query('SELECT a.*, t.name AS topic_name FROM articles a JOIN topics t ON t.id = a.topic_id WHERE a.id = $1', [validId(id)]);
  return article ?? null;
}

export function parseSites(input) {
  const urls = new Set();
  for (const line of String(input ?? '').split(/[\s,،]+/).filter(Boolean)) {
    const value = /^[a-z]+:\/\//i.test(line) ? line : `https://${line}`;
    let url;
    try {
      url = assertPublicUrl(value);
    } catch {
      throw new Error(`"${line}" is not a website address`);
    }
    url.hash = '';
    urls.add(url.href);
  }
  return [...urls].slice(0, 20);
}

export async function saveTopic(id, form) {
  const name = String(form.name ?? '').trim().slice(0, 80);
  if (!name) throw new Error('Give the topic a name');
  const sites = parseSites(form.sites);
  if (!sites.length) throw new Error('Add at least one website');
  const values = [name, parseTerms(form.any), parseTerms(form.must), parseTerms(form.exclude), form.sort === 'oldest' ? 'oldest' : 'newest'];
  if (id) {
    const rows = await query('UPDATE topics SET name=$1, any_terms=$2, must_terms=$3, exclude_terms=$4, sort=$5, checked_at=NULL WHERE id=$6 RETURNING id', [...values, id]);
    if (!rows.length) throw new Error('This topic no longer exists');
  } else {
    [{ id }] = await query('INSERT INTO topics (name, any_terms, must_terms, exclude_terms, sort) VALUES ($1,$2,$3,$4,$5) RETURNING id', values);
  }
  await query('DELETE FROM sites WHERE topic_id = $1 AND NOT (url = ANY($2))', [id, sites]);
  for (const url of sites) await query('INSERT INTO sites (topic_id, url) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, url]);
  await rematch(id);
  return id;
}

export const deleteTopic = (id) => query('DELETE FROM topics WHERE id = $1', [id]);

// Applies changed keywords to the articles already stored.
export async function rematch(topicId) {
  const [topic] = await query('SELECT * FROM topics WHERE id = $1', [topicId]);
  let last = 0;
  for (;;) {
    const rows = await query('SELECT id, title, excerpt, text FROM articles WHERE topic_id = $1 AND id > $2 ORDER BY id LIMIT 200', [topicId, last]);
    if (!rows.length) return;
    last = rows.at(-1).id;
    const matches = rows.map((a) => ({ id: a.id, matched: matchArticle(topic, a), headline: headlineMatches(topic, a.title) }));
    await query(`
      UPDATE articles a SET in_headline = m.headline, matched = CASE WHEN m.matched IS NULL OR m.matched = 'null'::jsonb THEN NULL
        ELSE ARRAY(SELECT jsonb_array_elements_text(m.matched)) END
      FROM jsonb_to_recordset($1::jsonb) AS m(id int, matched jsonb, headline boolean) WHERE a.id = m.id`, [JSON.stringify(matches)]);
  }
}
