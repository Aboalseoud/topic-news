import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import { absolute, blocksText, clean, dateFromUrl, parseDate, toBlocks } from './blocks.js';

export { blocksText, dateFromUrl, parseDate };

export function stripTags(html) {
  if (!html) return '';
  const { document } = parseHTML(`<!doctype html><html><body><div>${html}</div></body></html>`);
  return clean(document.body.textContent);
}

export function blocksFromHtml(html, base) {
  const { document } = parseHTML(`<!doctype html><html><body><div>${html ?? ''}</div></body></html>`);
  return toBlocks(document.body, base);
}

function jsonLdDate(document) {
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const m = script.textContent.match(/"datePublished"\s*:\s*"([^"]+)"/);
    if (m) return m[1];
  }
  return null;
}

const EXTRAS = /(^|[\s_-])(author-?box|newsletters?|nwsl|subscribe|sign-?up|preferred-source|related|recommended|top_stories|share|sharing|social|comments?|tag_?(item|list|cloud)s?|post-tags|promo|breadcrumbs?)([\s_-]|$)/i;

// Takes out sign-up boxes, author profiles and links to other stories, which
// would otherwise be shown, and matched, as if they were part of the article.
function removeExtras(document) {
  const total = document.body?.textContent.length ?? 0;
  for (const el of [...(document.body?.querySelectorAll('[class], [id]') ?? [])]) {
    if (!EXTRAS.test(`${el.getAttribute('class') ?? ''} ${el.id ?? ''}`)) continue;
    // A page can mark its whole layout with such a name; keep anything large.
    if (/^(body|main|article)$/i.test(el.tagName) || el.querySelector('article, h1') || el.textContent.length > total * 0.4) continue;
    el.remove();
  }
}

export function extractArticle(html, url) {
  const { document } = parseHTML(html);
  const meta = (...names) => {
    for (const name of names) {
      const value = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content');
      if (value) return clean(value);
    }
    return '';
  };
  const title = meta('og:title', 'twitter:title') || clean(document.querySelector('h1')?.textContent) || clean(document.querySelector('title')?.textContent);
  const excerpt = meta('og:description', 'description');
  const image = absolute(meta('og:image', 'twitter:image'), url);
  const publishedAt = parseDate(meta('article:published_time', 'date', 'pubdate', 'parsely-pub-date'))
    ?? parseDate(jsonLdDate(document))
    ?? parseDate(document.querySelector('time[datetime]')?.getAttribute('datetime'))
    ?? dateFromUrl(url);
  let blocks = [];
  removeExtras(document);
  const parsed = new Readability(document, { charThreshold: 200 }).parse();
  if (parsed?.content) blocks = blocksFromHtml(parsed.content, url);
  return { title, excerpt, image, publishedAt, blocks, text: blocksText(blocks) };
}
