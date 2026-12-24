import test from 'node:test';
import assert from 'node:assert/strict';
import { matchArticle, parseTerms, searchQueries, addressMatches, headlineMatches, termRegex, normalize } from '../lib/match.js';
import { assertPublicUrl, isPrivateAddress } from '../lib/net.js';
import { isAllowed, parseRobots } from '../lib/robots.js';
import { extractArticle, blocksFromHtml } from '../lib/extract.js';
import { cleanUrl, pageLinks, parseFeed } from '../lib/sources.js';
import { createSession, sessionIsValid, passwordIsRight } from '../lib/session.js';

const evs = { must_terms: ['BYD'], any_terms: ['"Yuan Up"', '"Yuan UP"'], exclude_terms: [] };
const has = (term, text) => termRegex(term).test(normalize(text));

test('finds the BYD Yuan Up but not other BYD news or the currency', () => {
  assert.deepEqual(matchArticle(evs, { title: 'BYD launches Yuan Up in Europe' }), ['BYD', '"Yuan Up"']);
  assert.ok(matchArticle(evs, { title: 'BYD adds new Yuan UP trim' }));
  assert.ok(matchArticle(evs, { title: 'BYD news', text: 'The Yuan-Up was shown' }));
  assert.equal(matchArticle(evs, { title: 'BYD launches Qin Plus' }), null);
  assert.equal(matchArticle(evs, { title: 'BYD revenue was 10 billion yuan up 5%' }), null);
  assert.equal(matchArticle(evs, { title: 'Yuan Up rival from Geely' }), null);
});

test('keywords match whole words, ignore case and respect exclusions', () => {
  assert.ok(has('byd', 'BYD’s sales'));
  assert.ok(!has('byd', 'Bydgoszcz'));
  assert.ok(has('c++', 'a C++ course'));
  assert.equal(matchArticle({ ...evs, exclude_terms: ['recall'] }, { title: 'BYD Yuan Up recall' }), null);
  assert.deepEqual(matchArticle({ must_terms: [], any_terms: [], exclude_terms: [] }, { title: 'x' }), []);
});

test('Arabic spelling variants and attached prefixes match', () => {
  assert.ok(has('سيارة', 'السياره الجديدة'));
  assert.ok(has('أحمد', 'قال احمد'));
  assert.ok(has('سيارة', 'والسيارة'));
  assert.ok(has('سيارة', 'للسيارة'));
  assert.ok(!has('كتاب', 'مكتاب'));
});

test('keyword lists and archive searches', () => {
  assert.deepEqual(parseTerms('byd, yuan up\nBYD،سيارة'), ['byd', 'yuan up', 'سيارة']);
  assert.deepEqual(searchQueries(evs), ['byd "yuan up"']);
  assert.deepEqual(searchQueries({ must_terms: ['a'], any_terms: [] }), ['a']);
});

test('article addresses', () => {
  assert.ok(addressMatches(evs, 'https://x.com/2025/07/31/byd-adds-new-yuan-up-entry-level-trim/'));
  assert.ok(!addressMatches(evs, 'https://x.com/2025/07/31/byd-qin-plus/'));
  assert.ok(addressMatches({ must_terms: ['سيارة'], any_terms: [] }, `https://x.com/${encodeURIComponent('سيارة-جديدة')}/`));
});

test('headline matches', () => {
  assert.ok(headlineMatches(evs, 'Yuan Up arrives in Malaysia'));
  assert.ok(!headlineMatches(evs, 'BYD enters Croatia'));
  assert.ok(headlineMatches({ must_terms: [], any_terms: [] }, 'Anything'));
});

test('only public addresses are opened', () => {
  for (const url of ['http://localhost/', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://2130706433/', 'file:///etc/passwd', 'http://a:b@example.com/', 'http://[::ffff:127.0.0.1]/', 'http://intranet/']) {
    assert.throws(() => assertPublicUrl(url), undefined, url);
  }
  assert.ok(assertPublicUrl('https://cnevpost.com/'));
  assert.ok(isPrivateAddress('::ffff:10.0.0.1'));
  assert.ok(!isPrivateAddress('8.8.8.8'));
});

test('robots rules', () => {
  const r = parseRobots('User-agent: a\nUser-agent: *\nDisallow: /wp-admin/\nDisallow: /*?s=\nAllow: /wp-admin/ok\n\nUser-agent: other\nDisallow: /\nSitemap: https://x.com/s.xml');
  assert.ok(isAllowed(r, 'https://x.com/news'));
  assert.ok(!isAllowed(r, 'https://x.com/wp-admin/a'));
  assert.ok(isAllowed(r, 'https://x.com/wp-admin/ok'));
  assert.ok(!isAllowed(r, 'https://x.com/?s=byd'));
  assert.deepEqual(r.sitemaps, ['https://x.com/s.xml']);
  assert.ok(!isAllowed(parseRobots('User-agent: *\nDisallow: /'), 'https://x.com/'));
});

test('feeds', () => {
  const items = parseFeed('<?xml version="1.0"?><rss><channel><item><title><![CDATA[BYD &amp; co]]></title><link>https://x.com/a/?utm_source=rss</link><pubDate>Mon, 21 Dec 2026 08:00:00 +0000</pubDate><description>&lt;p&gt;Hi&lt;/p&gt;</description></item></channel></rss>', 'https://x.com/feed/');
  assert.equal(items[0].url, 'https://x.com/a/');
  assert.equal(items[0].title, 'BYD & co');
  assert.equal(items[0].excerpt, 'Hi');
  assert.equal(items[0].publishedAt.toISOString(), '2026-12-21T08:00:00.000Z');
  assert.equal(parseFeed('<feed><entry><title>T</title><link href="/b"/><updated>2026-01-02T00:00:00Z</updated></entry></feed>', 'https://x.com/')[0].url, 'https://x.com/b');
  assert.equal(parseFeed('<html><body>no</body></html>', 'https://x.com/'), null);
  assert.equal(cleanUrl('javascript:alert(1)', 'https://x.com'), null);
});

test('article pages become plain text blocks', () => {
  const p = 'BYD has launched the Yuan Up compact electric SUV in another market, the company said in a statement on Monday. '.repeat(3);
  const a = extractArticle(`<html><head><title>t</title><meta property="og:title" content="Yuan Up arrives"><meta property="article:published_time" content="2026-12-01T10:00:00Z"></head><body><nav>Menu</nav><article><p>${p}</p><h2>Price</h2><p>${p}</p><img src="/i.jpg" alt="car"><script>evil()</script><p>${p}</p><div class="b-author-box"><p>About the writer of this story, who likes cars.</p></div></article></body></html>`, 'https://x.com/2026/12/01/a/');
  assert.equal(a.title, 'Yuan Up arrives');
  assert.equal(a.publishedAt.toISOString(), '2026-12-01T10:00:00.000Z');
  assert.ok(a.blocks.some((b) => b.type === 'img' && b.src === 'https://x.com/i.jpg'));
  assert.ok(!a.text.includes('evil') && !a.text.includes('Menu') && !a.text.includes('About the writer'));
  assert.deepEqual(blocksFromHtml('<ul><li>One</li><li>Two</li></ul>', 'https://x.com').map((b) => b.type), ['li', 'li']);
});

test('links on a page', () => {
  const links = pageLinks('<a href="/2026/12/21/byd-to-enter-f1/">BYD to enter F1 by acquiring a team</a><a href="/tag/byd-news-and-more-news">All the BYD news on this site</a><a href="https://other.com/2026/12/21/x/">Another site article title</a>', 'https://x.com/');
  assert.deepEqual(links.map((l) => l.url), ['https://x.com/2026/12/21/byd-to-enter-f1/']);
});

test('sessions', () => {
  process.env.APP_PASSWORD = 'correct horse';
  const token = createSession();
  assert.ok(sessionIsValid(token));
  assert.ok(!sessionIsValid(token.replace(/^\d/, '9')));
  assert.ok(!sessionIsValid(token, Date.now() + 61 * 86400e3));
  assert.ok(passwordIsRight('correct horse') && !passwordIsRight('wrong'));
  process.env.APP_PASSWORD = 'changed password';
  assert.ok(!sessionIsValid(token));
});

test('the job finds its article reader', async () => {
  assert.equal(typeof (await import('../local/cars.mjs')).readCars, 'function');
});
