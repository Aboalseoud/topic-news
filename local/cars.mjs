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
const FEED_PAGES = 4;
const MAX_PAGES = 60;

// WordPress sites that let everyone search give full articles directly.
async function fromSearch(origin, robots) {
  const found = new Map();
  for (const search of SEARCHES) {
    const url = `${origin}/wp-json/wp/v2/posts?per_page=50&orderby=date&search=${encodeURIComponent(search)}&_fields=date_gmt,title,link,content`;
    const { text } = await getText(url, { checkUrl: robots.check });
    for (const p of JSON.parse(text)) {
      found.set(p.link, { url: p.link, title: stripTags(p.title.rendered), date: `${p.date_gmt}Z`, text: () => blocksText(blocksFromHtml(p.content.rendered, p.link)) });
    }
  }
  return [...found.values()];
}

async function fromFeed(origin, robots) {
  const found = [];
  for (let page = 1; page <= FEED_PAGES; page++) {
    const { text, url } = await getText(`${origin}/feed/${page > 1 ? `?paged=${page}` : ''}`, { checkUrl: robots.check });
    found.push(...parseFeed(text, url).map((i) => ({ url: i.url, title: i.title, date: i.publishedAt && new Date(i.publishedAt).toISOString() })));
  }
  return found;
}

export async function readCars(websites) {
  const cars = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  // Rows from before there was one for each trim are read again.
  const unread = (url) => !cars.articles[url] || (cars.articles[url].row && !cars.articles[url].row.trims);
  const robots = robotsChecker();
  let worked = 0;
  for (const origin of new Set(websites.map((w) => new URL(w).origin))) {
    let items;
    try {
      items = await fromSearch(origin, robots).catch(() => fromFeed(origin, robots));
    } catch (err) {
      console.log(`Cars | ${origin} | ${err.message}`);
      continue;
    }
    worked++;
    let read = 0;
    let cells = 0;
    for (const item of items.filter((i) => i.date && unread(i.url) && isLaunch(i.title)).slice(0, MAX_PAGES)) {
      try {
        const text = item.text ? item.text() : await getText(item.url, { checkUrl: robots.check }).then((p) => extractArticle(p.text, p.url).text);
        const row = readSpecs({ ...item, text });
        cars.articles[item.url] = { title: item.title, date: item.date, row };
        read++;
        if (row) cells++;
      } catch { /* Tried again next time. */ }
    }
    console.log(`Cars | ${origin} | ${read} new launch articles, ${cells} with specs`);
  }
  if (worked) cars.checked = new Date().toISOString();
  fs.writeFileSync(FILE, `${JSON.stringify(cars)}\n`);
}
