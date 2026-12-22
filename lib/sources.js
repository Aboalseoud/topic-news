import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { getText } from './net.js';
import { addressMatches } from './match.js';
import { stripTags, blocksFromHtml, blocksText, parseDate, dateFromUrl } from './extract.js';

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#', processEntities: true, htmlEntities: true });
const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const str = (v) => (v == null ? '' : typeof v === 'object' ? String(v['#'] ?? '') : String(v));

// The same article reached through different tracking links is one article.
export function cleanUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_|ref$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

const bare = (host) => host.replace(/^www\./, '');
export const sameSite = (a, b) => bare(new URL(a).hostname) === bare(new URL(b).hostname);

function withContent(item, html) {
  if (!html) return item;
  const blocks = blocksFromHtml(html, item.url);
  const text = blocksText(blocks);
  // Shorter content is only a teaser; the page itself is read instead.
  return text.length > 700 && !/(\[…\]|\[\.\.\.\]|read more)\s*$/i.test(text) ? { ...item, blocks, text } : item;
}

export function parseFeed(text, base) {
  let doc;
  try {
    doc = xml.parse(text);
  } catch {
    return null;
  }
  const channel = doc.rss?.channel ?? doc['rdf:RDF'];
  if (channel) {
    return list(channel.item ?? doc['rdf:RDF']?.item).map((it) => {
      const url = cleanUrl(str(it.link).trim() || str(it.guid).trim(), base);
      if (!url) return null;
      return withContent({
        url,
        title: stripTags(str(it.title)),
        excerpt: stripTags(str(it.description)).slice(0, 600),
        publishedAt: parseDate(str(it.pubDate) || str(it['dc:date'])) ?? dateFromUrl(url),
      }, str(it['content:encoded']));
    }).filter(Boolean);
  }
  if (doc.feed) {
    return list(doc.feed.entry).map((it) => {
      const links = list(it.link);
      const link = links.find((l) => !l['@rel'] || l['@rel'] === 'alternate') ?? links[0];
      const url = cleanUrl(link?.['@href'] ?? '', base);
      if (!url || !link) return null;
      return withContent({
        url,
        title: stripTags(str(it.title)),
        excerpt: stripTags(str(it.summary)).slice(0, 600),
        publishedAt: parseDate(str(it.published) || str(it.updated)) ?? dateFromUrl(url),
      }, str(it.content));
    }).filter(Boolean);
  }
  return null;
}

async function tryFeed(url, checkUrl) {
  const res = await getText(url, { checkUrl });
  const items = parseFeed(res.text, res.url);
  return items?.length ? { url: res.url, items } : null;
}

export function pageLinks(html, pageUrl) {
  const { document } = parseHTML(html);
  const seen = new Map();
  for (const a of document.querySelectorAll('a[href]')) {
    const url = cleanUrl(a.getAttribute('href'), pageUrl);
    if (!url || !sameSite(url, pageUrl)) continue;
    const { pathname } = new URL(url);
    if (/\/(tag|tags|category|topics?|author|page|search|login|about|contact|privacy)(\/|$)/i.test(pathname)) continue;
    const title = (a.getAttribute('title') || a.textContent).replace(/\s+/g, ' ').trim();
    const looksLikeArticle = dateFromUrl(url) || /\d{5,}/.test(pathname) || pathname.split('/').pop().split('-').length >= 4 || pathname.split('/').at(-2)?.split('-').length >= 4;
    if (!looksLikeArticle || title.length < 20) continue;
    if (!seen.has(url) || seen.get(url).title.length < title.length) {
      seen.set(url, { url, title: title.slice(0, 300), excerpt: '', publishedAt: dateFromUrl(url) });
    }
  }
  return [...seen.values()].slice(0, 40);
}

async function fromSitemaps(siteUrl, robots) {
  const { sitemaps } = await robots.rulesFor(siteUrl);
  const queue = [...sitemaps, new URL('/sitemap.xml', siteUrl).href].filter((u, i, all) => all.indexOf(u) === i).slice(0, 4);
  const items = [];
  for (let opened = 0; queue.length && opened < 6; opened++) {
    try {
      const res = await getText(queue.shift(), { checkUrl: robots.check });
      const doc = xml.parse(res.text);
      const maps = list(doc.sitemapindex?.sitemap)
        .filter((m) => !/(categor|tag|author|page|image|video)/i.test(str(m.loc)))
        .sort((a, b) => (/news/i.test(str(b.loc)) - /news/i.test(str(a.loc))) || str(b.lastmod).localeCompare(str(a.lastmod)));
      queue.unshift(...maps.slice(0, 2).map((m) => str(m.loc)));
      for (const u of list(doc.urlset?.url)) {
        const url = cleanUrl(str(u.loc), res.url);
        if (!url || !sameSite(url, siteUrl) || new URL(url).pathname === '/') continue;
        const news = u['news:news'];
        items.push({ url, title: str(news?.['news:title']), excerpt: '', publishedAt: parseDate(str(news?.['news:publication_date'])) ?? dateFromUrl(url), seen: parseDate(str(u.lastmod)) });
      }
    } catch {
      // Try the next sitemap.
    }
    if (items.length > 30) break;
  }
  const time = (i) => (i.publishedAt ?? i.seen)?.getTime() ?? 0;
  return items.sort((a, b) => time(b) - time(a)).slice(0, 40);
}

// Finds a site's latest articles: a news feed first, then its sitemap, then
// the links on the page. Returns { method, feedUrl, items }.
export async function latestArticles(site, robots) {
  const checkUrl = robots.check;
  if (site.feed_url) {
    const feed = await tryFeed(site.feed_url, checkUrl).catch(() => null);
    if (feed) return { method: 'feed', feedUrl: site.feed_url, items: feed.items };
  }

  let page = null;
  let pageError = null;
  try {
    page = await getText(site.url, { checkUrl });
  } catch (err) {
    pageError = err;
  }

  if (page) {
    const direct = parseFeed(page.text, page.url);
    if (direct?.length) return { method: 'feed', feedUrl: page.url, items: direct };
  }
  const candidates = [];
  if (page) {
    const { document } = parseHTML(page.text);
    for (const link of document.querySelectorAll('link[rel="alternate"][href]')) {
      const href = cleanUrl(link.getAttribute('href'), page.url);
      if (href && /rss|atom/i.test(link.getAttribute('type') ?? '') && !/comments/i.test(href)) candidates.push(href);
    }
  }
  const root = page?.url ?? site.url;
  candidates.push(new URL('feed/', root.endsWith('/') ? root : `${root}/`).href, new URL('/feed/', root).href, new URL('/rss.xml', root).href, new URL('/rss', root).href);
  for (const url of [...new Set(candidates)].slice(0, 6)) {
    const feed = await tryFeed(url, checkUrl).catch(() => null);
    if (feed) return { method: 'feed', feedUrl: feed.url, items: feed.items };
  }

  const mapped = await fromSitemaps(site.url, robots).catch(() => []);
  if (mapped.length) return { method: 'sitemap', feedUrl: null, items: mapped };
  if (page) {
    const links = pageLinks(page.text, page.url);
    if (links.length) return { method: 'links', feedUrl: null, items: links };
  }
  throw pageError ?? new Error('No articles were found on this site');
}

async function searchWordPress(origin, query, robots) {
  const res = await getText(`${origin}/wp-json/wp/v2/posts?search=${encodeURIComponent(query)}&orderby=relevance&per_page=50&_fields=link,date_gmt,title,excerpt,content`, { checkUrl: robots.check, timeout: 25000 });
  return JSON.parse(res.text).map((p) => {
    const url = cleanUrl(p.link, origin);
    if (!url || !sameSite(url, origin)) return null;
    return withContent({
      url,
      title: stripTags(p.title?.rendered),
      excerpt: stripTags(p.excerpt?.rendered).slice(0, 600),
      publishedAt: parseDate(p.date_gmt ? `${p.date_gmt}Z` : null) ?? dateFromUrl(url),
    }, p.content?.rendered);
  }).filter(Boolean);
}

// Looks through the site's own list of all its articles for addresses that
// name the topic, such as /2025/07/31/byd-adds-new-yuan-up-trim/.
async function searchSitemaps(siteUrl, topic, robots) {
  const { sitemaps } = await robots.rulesFor(siteUrl);
  const found = new Map();
  const seen = new Set();
  const queue = sitemaps.length ? [...sitemaps] : [new URL('/sitemap.xml', siteUrl).href];
  const deadline = Date.now() + 60e3;
  const open = async (url) => {
    try {
      const doc = xml.parse((await getText(url, { checkUrl: robots.check })).text);
      const maps = list(doc.sitemapindex?.sitemap).map((m) => str(m.loc)).filter((loc) => loc && !/(categor|tag|author|page-|image|video)/i.test(loc));
      queue.push(...maps.reverse());
      for (const u of list(doc.urlset?.url)) {
        const link = cleanUrl(str(u.loc), siteUrl);
        if (link && sameSite(link, siteUrl) && addressMatches(topic, link)) {
          found.set(link, { url: link, title: '', excerpt: '', publishedAt: dateFromUrl(link), seen: parseDate(str(u.lastmod)) });
        }
      }
    } catch {
      // Try the next part of the list.
    }
  };
  while (queue.length && seen.size < 45 && Date.now() < deadline) {
    const batch = [...new Set(queue.splice(0, 3))].filter((url) => !seen.has(url));
    batch.forEach((url) => seen.add(url));
    await Promise.all(batch.map(open));
  }
  const time = (i) => (i.publishedAt ?? i.seen)?.getTime() ?? 0;
  return [...found.values()].sort((a, b) => time(b) - time(a)).slice(0, 50);
}

// Older articles about the topic: through the site's search if it is open to
// readers like this one (many WordPress sites), otherwise its list of articles.
export async function searchArchive(siteUrl, topic, queries, robots) {
  const { origin } = new URL(siteUrl);
  try {
    const items = [];
    for (const query of queries) items.push(...await searchWordPress(origin, query, robots));
    if (items.length) return items;
  } catch {
    // Not available on this site.
  }
  return searchSitemaps(siteUrl, topic, robots);
}
