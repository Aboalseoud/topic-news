// The links that a person added on the page and sent with "Check now", kept in
// links.json: news websites, YouTube channels, and pages such as a carmaker's
// specifications. Each page is opened in a browser, because many carmakers
// build their tables there, and read by the same rules as a PDF.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { channelLink, isYouTube } from '../lib/channels.js';
import { extractArticle } from '../lib/extract.js';
import * as Official from '../lib/official.js';
import { carIn, pdfSpecs } from '../lib/pdfspecs.js';
import { assertPublicUrl, getText, HttpError, USER_AGENT } from '../lib/net.js';
import { friendlyError } from '../lib/refresh.js';
import { robotsChecker } from '../lib/robots.js';
import { isLaunch, readSpecs } from '../lib/specs.js';

const MOST = 200; // Links of each kind.
const AGAIN = 7 * 864e5; // Pages are read again after a week, or when they are sent again.
const TIME = 4 * 60e3;
const VISITS = 8; // Pages of one website, when the link itself has no table.
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'; // GitHub's machines have it.

const bare = (url) => new URL(url).hostname.replace(/^www\./, '');
const empty = () => ({ news: {}, channels: [], pages: {}, topics: {} });

// A topic that its owner made visible to everyone, as the page sends it.
function cleanTopic(t, good) {
  const terms = (list) => (Array.isArray(list) ? list : []).slice(0, 100).map((x) => String(x).trim().slice(0, 200)).filter(Boolean);
  const name = String(t?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const websites = good(t?.websites, () => true).slice(0, 20);
  if (!/^[\w-]{1,40}$/.test(t?.id) || t.id === '__proto__' || !name || !websites.length) return null;
  return { name, websites, must_include: terms(t.must), include_any: terms(t.any), exclude: terms(t.exclude), order: t.sort === 'oldest' ? 'oldest' : 'newest' };
}

// sent: what the page sends, as JSON: { news: { topic: [url] }, channels, pages,
// remove, topics: [topic], hide: [topic id] }. taken: names of other topics.
export function addLinks(links, sent, taken = []) {
  const all = { ...empty(), ...structuredClone(links) };
  if (!sent) return all;
  const { news = {}, channels = [], pages = [], remove = [], topics = [], hide = [] } = JSON.parse(sent);
  const good = (list, fits) => (Array.isArray(list) ? list : []).slice(0, MOST).flatMap((url) => {
    try {
      const { href } = assertPublicUrl(String(url));
      return href.length < 500 && fits(href) ? [href] : [];
    } catch {
      return [];
    }
  });
  const gone = new Set(good(remove, () => true));
  const join = (old, more) => [...new Set([...old, ...more])].filter((u) => !gone.has(u)).slice(0, MOST);
  for (const [topic, urls] of Object.entries(news).slice(0, 50)) all.news[topic] = good(urls, (u) => !isYouTube(u));
  for (const topic of Object.keys(all.news)) all.news[topic] = join(all.news[topic], []);
  all.channels = join(all.channels, good(channels, channelLink).map(channelLink));
  for (const url of gone) delete all.pages[url];
  for (const url of good(pages, (u) => !isYouTube(u))) if (all.pages[url] || Object.keys(all.pages).length < MOST) all.pages[url] = { ...all.pages[url], at: 0 };
  for (const id of Array.isArray(hide) ? hide : []) delete all.topics[id];
  for (const t of (Array.isArray(topics) ? topics : []).slice(0, 50)) {
    const clean = cleanTopic(t, good);
    if (!clean) continue;
    // Two topics with one name would be taken for the same one.
    const names = new Set([...taken, ...Object.entries(all.topics).filter(([id]) => id !== t.id).map(([, o]) => o.name)].map((n) => n.toLowerCase()));
    const { name } = clean;
    for (let n = 2; names.has(clean.name.toLowerCase()); n++) clean.name = `${name} (${n})`;
    all.topics[t.id] = { ...clean, at: Date.now() };
  }
  return all;
}

// Runs in the page: every block of text with its place, as if on paper.
function textBlocks() {
  const blocks = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim()) continue;
    let box = node.parentElement;
    if (/^(?:SCRIPT|STYLE|NOSCRIPT|OPTION|TEMPLATE)$/.test(box.tagName) || !box.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    while (getComputedStyle(box).display === 'inline' && box.parentElement) box = box.parentElement;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const old = blocks.get(box);
    if (!old) blocks.set(box, { s: node.data, l: r.left, r: r.right, t: r.top, b: r.bottom, h: parseFloat(getComputedStyle(box).fontSize) });
    else Object.assign(old, { s: `${old.s}${/\s$/.test(old.s) || /^\s/.test(node.data) ? '' : r.top > old.b - 2 ? ' ' : ''}${node.data}`, l: Math.min(old.l, r.left), r: Math.max(old.r, r.right), t: Math.min(old.t, r.top), b: Math.max(old.b, r.bottom) });
  }
  return [...blocks.values()].map(({ s, l, r, t, b, h }) => ({ s: s.replace(/\s+/g, ' ').trim(), x: l, w: r - l, h, y: 1e6 - (t + b) / 2 - scrollY - 0.35 * h })).filter((c) => c.s.length < 300);
}

const SPECS = /spec|config|parameter|datasheet|technical|参数|配置|مواصفات/i;
const CARS = /model|vehicle|car|suv|sedan|ev\b|车型|سيار/i;

async function openPage(browser, url, robots) {
  assertPublicUrl(url);
  await robots.check(url);
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, userAgent: `${browser.userAgent} ${USER_AGENT}` });
  try {
    const answer = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30e3 });
    if (answer && !answer.ok()) throw new HttpError(answer.status());
    await page.waitForLoadState('networkidle', { timeout: 8e3 }).catch(() => {});
    // Many pages only fill in what has been on the screen.
    await page.evaluate(async () => {
      for (let y = 0; y < Math.min(document.body.scrollHeight, 30000); y += 1000) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
      scrollTo(0, 0);
    });
    await page.waitForTimeout(500);
    const cells = await page.evaluate(textBlocks);
    const links = await page.evaluate(() => [...document.links].map((a) => ({ url: a.href.split('#')[0], text: `${a.textContent} ${a.title}`.trim().slice(0, 120) })));
    const heading = await page.evaluate(() => `${document.title}\n${document.querySelector('h1')?.textContent ?? ''}`);
    return { url: page.url(), cells, links, heading: heading.replace(/[ \t]+/g, ' ').trim() };
  } finally {
    await page.close();
  }
}

const UNIT_NAME = /^\d+(?:\.\d+)?\s*(?:h|kw|kwh|km|mm|l|v|w|s|min)\b(?!.*[A-Za-z\u4e00-\u9fff]{3})/i;
// The brands in Chinese: the ones that share a website, and the words that are not a model.
const SHARED = [['Aito', /问界/], ['Shangjie', /尚界/], ['Luxeed', /智界/], ['Stelato', /享界/], ['Maextro', /尊界/]];
const NOT_MODEL = /参数|配置|表|对比|官网|官方|网站|首页|鸿蒙智行|科技|未来|先达|全新|\d{2,4}款|汽车|长城|比亚迪|方程豹|广汽|埃安|昊铂|问界|尚界|智界|享界|尊界|阿维塔|深蓝|启源|长安|欧拉|哈弗|魏牌|星途|奇瑞|捷途|极狐|吉利|银河|领克|智己|名爵|荣威|岚图|小鹏|理想|蔚来|零跑|小米|极氪|北京|车型|价格|外观|试驾|新(?=[A-Z])/g;
// "G318 AWD Air", "G318 AWD Pro": the words that all the names begin with.
const shared = (names) => (names.length < 2 ? '' : names.reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); }).replace(/(?:[前后四两]驱|纯电|增程|插混).*/, ''));
const chineseModel = (heading) => heading.split(/[\n|｜_/-]/).map((p) => p.replace(NOT_MODEL, '').replace(/及.*/, '').trim()).find((p) => /[A-Za-z0-9\u4e00-\u9fff]{2}/.test(p) && p.length <= 16);

// The rows on one open page, or none.
export function rowsOf({ url, cells, heading }, { companies, rows, today }) {
  const pages = [{ n: 1, cells }];
  const { trims, chinese } = pdfSpecs(pages, Official, true);
  // "Max 19.99万元": the price is not part of the name.
  for (const t of trims) t.name = t.name.replace(/\s*[¥￥]?\d+(?:\.\d+)?\s*万元?起?/g, '').trim();
  if (trims.some((t) => UNIT_NAME.test(t.name) || /^[A-Z]\d{2}[A-Z]{0,2}$/.test(t.name))) return []; // Values, read as names.
  // A car with an engine does not say "electric" in its rows, so it could pass for one without.
  const engine = /增程|插混|插电|发动机|油箱|Hi4|\bengine\b|\bPHEV\b|range extender/i.test(cells.map((c) => c.s).join(' '));
  for (const t of trims) if (engine && t.cells.powertype?.v === 'EV' && !/纯电|\belectric\b/i.test(t.name)) { delete t.cells.powertype; delete t.cells.power; }
  const written = (t) => /\(([^()]*[\u4e00-\u9fff][^()]*)\)$/.exec(t.name)?.[1] ?? t.name;
  const kept = trims.filter((t) => Object.keys(t.cells).filter((k) => k !== 'other').length >= 4);
  if (!kept.length) return [];
  const company = companies.find((c) => bare(c.url) === bare(url) || bare(url).endsWith(`.${bare(c.url)}`))?.company.replace(/ \(.*/, '');
  const car = carIn([{ cells: heading.split('\n').map((s) => ({ s })) }], heading, company ? [{ company }] : rows);
  if (company) car.company = company;
  if (company === 'HIMA') car.company = SHARED.find(([name, find]) => find.test(heading) || new RegExp(name, 'i').test(url))?.[0] ?? company;
  // "ATTO 3 | BYD": the title without the company.
  const title = heading.split('\n')[0].split(/\s*[|–—_:]\s*|\s-\s/).map((p) => p.replace(new RegExp(`\\b${car.company.replace(/[^\w ]/g, '\\$&')}\\b`, 'gi'), '').replace(/\b(?:spec\w*|config\w*|official|website|new|electric|car|suv|price|features?|egypt|overview)\b/gi, '').trim()).find((p) => p && p.length < 30);
  if (!car.company) throw new Error('The page has a table, but does not say which car it is');
  const model = (/[\u4e00-\u9fff]/.test(heading) ? chineseModel(heading) : car.model || title) || chineseModel(shared(trims.map(written))) ;
  if (!model || /^(?:max|pro|ultra|air|plus)\b/i.test(model)) throw new Error('The page has a table, but does not say which car it is');
  const place = new URL(url);
  const version = /\.eg$|egypt/i.test(place.hostname) || /^\/(?:[a-z]{2}-)?eg\b|egypt/i.test(place.pathname) ? 'Egypt' : chinese || /\.cn$/.test(place.hostname) ? 'Chinese' : 'Global';
  return kept.map((t, i) => ({
    version, auto: true, added: true, company: car.company, model, trim: t.name || (kept.length > 1 ? `Trim ${i + 1}` : 'One trim on the page'),
    ...(car.year && { year: { v: car.year, q: heading.slice(0, 160) } }),
    cells: Object.fromEntries(Object.entries(t.cells).map(([k, { v, q, calc, said }]) => [k, { v, q, ...((calc ?? said) && { calc: calc ?? said }) }])), read: today,
  }));
}

async function readPage(browser, start, robots, known) {
  const today = new Date().toISOString().slice(0, 10);
  // A launch article is read like the ones of the news websites.
  const html = await getText(start, { checkUrl: robots.check }).catch((err) => { if (err instanceof HttpError && err.status < 500) return null; throw err; });
  if (html && /html/.test(html.contentType)) {
    const a = extractArticle(html.text, html.url);
    if (a.publishedAt && isLaunch(a.title)) {
      const date = new Date(a.publishedAt).toISOString();
      const row = readSpecs({ title: a.title, text: a.text, date });
      if (row) return { article: { title: a.title, date, row } };
    }
  }
  if (known.sources?.has(start)) throw new Error('Its cars are already in the table');
  const [rows, seen] = [[], new Set()];
  const queue = [start];
  let first;
  while (queue.length && seen.size < VISITS) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    let page;
    try {
      page = await openPage(browser, url, robots);
    } catch (err) {
      if (url === start) throw err;
      continue;
    }
    seen.add(page.url);
    if (known.sources?.has(page.url)) continue;
    try {
      rows.push(...rowsOf(page, { ...known, today }).map((r) => ({ ...r, url: page.url })));
    } catch (err) {
      first ??= err;
    }
    // Only a page without a table leads on, to the pages that may have one.
    if (rows.length && url === start) break;
    const score = (l) => 2 * SPECS.test(`${l.url} ${l.text}`) + (url === start && CARS.test(`${new URL(l.url).pathname} ${l.text}`));
    queue.push(...page.links.filter((l) => /^https?:/.test(l.url) && bare(l.url) === bare(start) && !seen.has(l.url) && !/\.(?:pdf|zip|jpe?g|png|mp4)$/i.test(l.url) && score(l)).sort((a, b) => score(b) - score(a)).map((l) => l.url).slice(0, 20));
  }
  if (!rows.length) throw first ?? new Error('No specification table was found');
  return { rows };
}

// Opens the pages whose turn it is, and keeps what an earlier reading found
// when a page can't be read any more.
export async function readPages(links, known, articles) {
  const due = Object.entries(links.pages).filter(([, p]) => !(Date.now() - p.at < AGAIN)).sort(([, a], [, b]) => (a.at ?? 0) - (b.at ?? 0));
  if (!due.length) return;
  const until = Date.now() + TIME;
  const robots = robotsChecker();
  const browser = await chromium.launch({ executablePath: CHROME, env: { PATH: process.env.PATH, HOME: process.env.HOME }, ...(process.env.HTTPS_PROXY && { proxy: { server: process.env.HTTPS_PROXY } }) });
  try {
    const probe = await browser.newPage();
    browser.userAgent = (await probe.evaluate(() => navigator.userAgent)).replace('Headless', '');
    await probe.close();
    for (const [url, page] of due) {
      if (Date.now() > until) break;
      let limit;
      try {
        const found = await Promise.race([readPage(browser, url, robots, known), new Promise((_, no) => { limit = setTimeout(() => no(new Error('The site took too long to answer')), 90e3); })]);
        if (found.article) articles[url] = found.article;
        links.pages[url] = { at: Date.now(), rows: found.rows ?? [], ...(found.article && { article: true }) };
        console.log(`Links | ${url} | ${found.article ? 'a launch article' : `${found.rows.length} trims`}`);
      } catch (err) {
        links.pages[url] = { ...page, at: Date.now(), rows: page.rows ?? [], error: err.name === 'RobotsError' ? err.message : friendlyError(err).split('\n')[0].replace(/^page\.goto: Download is starting.*/, 'This link is a PDF').replace(/^page\.goto: /, '').replace(/^net::.*/, 'The site could not be reached') };
        console.log(`Links | ${url} | ${links.pages[url].error}`);
      }
      clearTimeout(limit);
    }
  } finally {
    await browser.close();
  }
}

const idOf = (url) => `l${crypto.createHash('sha256').update(url).digest('hex').slice(0, 10)}`;

// The rows of all pages as the dashboard wants them, without the trims that it
// already has from a better source.
export function linkRows(links, has) {
  const names = new Set(has.map((r) => [r.version, r.company, r.model, r.trim].join('|').toLowerCase()));
  const [rows, sources] = [[], {}];
  for (const { rows: found = [] } of Object.values(links.pages ?? {})) {
    for (const { cells, url, read, year, ...row } of found) {
      const name = [row.version, row.company, row.model, row.trim].join('|').toLowerCase();
      if (names.has(name)) continue;
      names.add(name);
      const s = idOf(url);
      sources[s] = { url, name: bare(url), date: read };
      rows.push({ ...row, ...(year && { year: { ...year, s } }), ...Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, { ...c, s }])) });
    }
  }
  return { rows, sources };
}

export const loadLinks = (file) => (fs.existsSync(file) ? { ...empty(), ...JSON.parse(fs.readFileSync(file, 'utf8')) } : empty());
export const saveLinks = (file, links) => fs.writeFileSync(file, `${JSON.stringify(links)}\n`);
