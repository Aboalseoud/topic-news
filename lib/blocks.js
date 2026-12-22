// Page content to plain blocks. No imports: the local HTML version uses this file too.

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'FORM', 'BUTTON', 'SVG', 'NAV', 'ASIDE', 'FOOTER', 'TEMPLATE', 'INPUT', 'SELECT']);
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'BODY', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'TABLE', 'TBODY', 'THEAD', 'TR', 'PRE', 'HEADER', 'DL', 'DT', 'DD', 'HR']);
export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function absolute(src, base) {
  try {
    const url = new URL(src, base);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

// Turns page HTML into plain blocks of text and pictures. Nothing from the
// site is ever put on our page as HTML, so a hostile page can't run code there.
export function toBlocks(root, base) {
  const blocks = [];
  const images = new Set();
  let buffer = '';
  const flush = (type) => {
    const text = clean(buffer);
    buffer = '';
    if (text) blocks.push({ type, text });
  };
  const walk = (node, type) => {
    if (node.nodeType === 3) {
      buffer += node.textContent;
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toUpperCase();
    if (SKIP.has(tag)) return;
    if (tag === 'BR') {
      flush(type);
      return;
    }
    if (tag === 'IMG') {
      const src = absolute(node.getAttribute('data-src') || node.getAttribute('data-lazy-src') || node.getAttribute('src') || '', base);
      if (src && !images.has(src)) {
        flush(type);
        images.add(src);
        blocks.push({ type: 'img', src, text: clean(node.getAttribute('alt')) });
      }
      return;
    }
    if (tag === 'TR') {
      flush(type);
      buffer = [...node.children].map((c) => clean(c.textContent)).filter(Boolean).join(' | ');
      flush('row');
      return;
    }
    if (BLOCK.has(tag)) {
      flush(type);
      const next = /^H[1-6]$/.test(tag) ? 'h' : tag === 'LI' ? 'li' : tag === 'BLOCKQUOTE' ? 'quote' : tag === 'FIGCAPTION' ? 'caption' : type;
      for (const child of [...node.childNodes]) walk(child, next);
      flush(next);
      return;
    }
    for (const child of [...node.childNodes]) walk(child, type);
  };
  walk(root, 'p');
  flush('p');
  return blocks.slice(0, 600);
}

export const blocksText = (blocks) => blocks.filter((b) => b.type !== 'img').map((b) => b.text).join('\n');

export function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 2 * 86400e3 || date.getFullYear() < 1995) return null;
  return date;
}

export function dateFromUrl(url) {
  const m = new URL(url).pathname.match(/\/(20\d\d)[/-](\d{1,2})[/-](\d{1,2})(?:\/|-|$)/);
  return m ? parseDate(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T00:00:00Z`) : null;
}
