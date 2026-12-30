// Looks for new launch articles on the websites in topics.json and keeps the
// specs it reads from each in cars.json. Every article is read once.
import fs from 'node:fs';
import { blocksFromHtml, blocksText, extractArticle, stripTags } from '../lib/extract.js';
import { getText } from '../lib/net.js';
import { robotsChecker } from '../lib/robots.js';
import { parseFeed } from '../lib/sources.js';
import { isLaunch, readSpecs } from '../lib/specs.js';

const FILE = new URL('../cars.json', import.meta.url);
const SEARCHES = ['launches yuan', 'launched CLTC kWh'];
const FEED_PAGES = 4; // Read every time.
const OLDER_PAGES = 15; // Further back each time, until the first article.
const TIME = 4 * 60e3; // For opening pages. What is left is read the next time.

// WordPress sites that let everyone search give full articles directly.
// All of them, until a page brings nothing that is still to read.
async function fromSearch(origin, robots, unread, deep) {
  let ended = true;
  const found = new Map();
  for (const search of SEARCHES) for (let page = 1; ; page++) {
    const url = `${origin}/wp-json/wp/v2/posts?per_page=50&page=${page}&orderby=date&search=${encodeURIComponent(search)}&_fields=date_gmt,title,link,content`;
    let posts;
    try {
      posts = JSON.parse((await getText(url, { checkUrl: robots.check, timeout: 40e3 })).text);
    } catch (err) {
      if (page === 1) throw err;
      if (err.status !== 400) ended = false; // 400: after the last page.
      break;
    }
    for (const p of posts) {
      found.set(p.link, { url: p.link, title: stripTags(p.title.rendered), date: `${p.date_gmt}Z`, text: () => blocksText(blocksFromHtml(p.content.rendered, p.link)) });
    }
    if (posts.length < 50 || (deep[origin] === 0 && !posts.some((p) => unread(p.link) && isLaunch(stripTags(p.title.rendered))))) break;
  }
  if (ended) deep[origin] = 0;
  return [...found.values()];
}

async function fromFeed(origin, robots, deep) {
  const found = [];
  const older = deep[origin] ?? FEED_PAGES;
  const pages = [...Array(FEED_PAGES).keys(), ...(older ? Array(OLDER_PAGES).keys().map((i) => older + i) : [])].map((i) => i + 1);
  for (const page of pages) {
    let answer;
    try {
      answer = await getText(`${origin}/feed/${page > 1 ? `?paged=${page}` : ''}`, { checkUrl: robots.check });
    } catch (err) {
      if (page === 1) throw err;
      if (page > FEED_PAGES && err.status === 404) deep[origin] = 0; // Before the first article.
      break;
    }
    const { text, url } = answer;
    if (page > FEED_PAGES) deep[origin] = page;
    found.push(...(parseFeed(text, url) ?? []).map((i) => ({ url: i.url, title: i.title, date: i.publishedAt && new Date(i.publishedAt).toISOString() })));
  }
  return found;
}

// saved(origin) gives the articles that the news check found, for a website
// that has neither a search nor a feed where WordPress puts them.
export async function readCars(websites, saved = async () => []) {
  const cars = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  // Rows from before there was one for each trim are read again.
  const unread = (url) => !cars.articles[url] || (cars.articles[url].row && !cars.articles[url].row.trims);
  const robots = robotsChecker();
  cars.deep ??= {};
  const waiting = (cars.waiting ??= {}); // Launch articles that are still to open.
  const until = Date.now() + TIME;
  let worked = 0;
  for (const origin of new Set(websites.map((w) => new URL(w).origin))) {
    let items;
    try {
      items = await fromSearch(origin, robots, unread, cars.deep).catch(() => fromFeed(origin, robots, cars.deep)).catch(async (err) => { const items = await saved(origin); if (items.length) return items; throw err; });
    } catch (err) {
      console.log(`Cars | ${origin} | ${err.message}`);
      continue;
    }
    worked++;
    let read = 0;
    let cells = 0;
    const known = new Set(items.map((i) => i.url));
    const queue = [...items, ...(waiting[origin] ?? []).filter((i) => !known.has(i.url))].filter((i) => i.date && unread(i.url) && isLaunch(i.title));
    waiting[origin] = queue.filter((i) => !i.text);
    for (const item of queue) {
      if (!item.text && Date.now() > until) break;
      try {
        const text = item.text ? item.text() : await getText(item.url, { checkUrl: robots.check }).then((p) => extractArticle(p.text, p.url).text);
        const row = readSpecs({ ...item, text });
        cars.articles[item.url] = { title: item.title, date: item.date, row };
        waiting[origin] = waiting[origin].filter((i) => i !== item);
        read++;
        if (row) cells++;
      } catch {
        // Tried again next time, but not for ever.
        item.tries = (item.tries ?? 0) + 1;
        waiting[origin] = waiting[origin].filter((i) => i.tries !== 3);
      }
    }
    console.log(`Cars | ${origin} | ${read} new launch articles, ${cells} with specs, ${waiting[origin].length} still to open`);
  }
  if (worked) cars.checked = new Date().toISOString();
  fs.writeFileSync(FILE, `${JSON.stringify(cars)}\n`);
}
