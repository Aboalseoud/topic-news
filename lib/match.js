// Keyword matching for English and Arabic.
//
// - Matching ignores case, except for a keyword written in "quotes", which must
//   match upper and lower case exactly. That separates the car "Yuan Up" from
//   the currency in "10 billion yuan up 5%".
// - Words must match whole: "byd" does not match "bydgoszcz".
// - A space in a keyword also matches a hyphen, so "yuan up" finds "yuan-up".
// - Arabic spelling variants are treated as equal, and common attached prefixes
//   (و ف ب ك ل ال) are allowed before a word.

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\s\-‐‑‒–_]+/g, ' ')
    .trim();
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isArabic = (s) => /^\p{Script=Arabic}/u.test(s);

export function parseTerm(raw) {
  const trimmed = String(raw ?? '').trim();
  const quoted = trimmed.match(/^["“”](.+)["“”]$/);
  return { text: normalize(quoted ? quoted[1] : trimmed), exact: Boolean(quoted) };
}

export function termRegex(raw) {
  const { text, exact } = parseTerm(raw);
  if (!text) return null;
  const prefix = isArabic(text) && !text.startsWith('ال') ? '(?:[وف]?(?:[بك]?(?:ال)?|لل?))?' : isArabic(text) ? '[وفبك]?' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${prefix}${escapeRe(text)}(?![\\p{L}\\p{N}])`, exact ? 'u' : 'iu');
}

// Returns the keywords found, or null when the article does not pass the filter.
export function matchArticle(topic, article) {
  const haystack = normalize(`${article.title ?? ''} \n ${article.excerpt ?? ''} \n ${article.text ?? ''}`);
  const found = (terms) => (terms ?? []).filter((t) => termRegex(t)?.test(haystack));
  if (found(topic.exclude_terms).length) return null;
  const must = found(topic.must_terms);
  if (must.length < (topic.must_terms ?? []).length) return null;
  const any = found(topic.any_terms);
  if ((topic.any_terms ?? []).length && !any.length) return null;
  return [...must, ...any];
}

// Whether the headline alone names what the topic is about. "Must include" words
// may be missing from a headline when one of the "any" words is there.
export function headlineMatches(topic, title) {
  const headline = normalize(title);
  const terms = topic.any_terms?.length ? topic.any_terms : topic.must_terms ?? [];
  return !terms.length || terms.some((t) => termRegex(t)?.test(headline));
}

// Splits what the person typed: one keyword per line or separated by commas.
export function parseTerms(input) {
  const seen = new Set();
  return String(input ?? '')
    .split(/[\n,،;؛]+/)
    .map((t) => t.trim())
    .filter((t) => {
      const { text, exact } = parseTerm(t);
      const key = exact ? `"${text}"` : text.toLowerCase();
      if (!text || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 30);
}

// Searches to run on a site for older articles: every "must" word together
// with each "any" word. Terms of several words are searched as a phrase.
export function searchQueries(topic) {
  const plain = (t) => parseTerm(t).text.toLowerCase();
  const phrase = (t) => (t.includes(' ') ? `"${t}"` : t);
  const must = (topic.must_terms ?? []).map((t) => phrase(plain(t))).join(' ');
  const any = [...new Set((topic.any_terms ?? []).map(plain))].map(phrase);
  const queries = any.length ? any.map((a) => `${must} ${a}`.trim()) : must ? [must] : [];
  return queries.slice(0, 6);
}

// Whether an article's address names what the topic is looking for. Used on
// lists of addresses without titles; the article's text is checked afterwards.
export function addressMatches(topic, url) {
  let path = new URL(url).pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the address as it is.
  }
  const words = normalize(path.replace(/\//g, ' '));
  const terms = topic.any_terms?.length ? topic.any_terms : topic.must_terms ?? [];
  return terms.some((t) => termRegex(parseTerm(t).text)?.test(words));
}
