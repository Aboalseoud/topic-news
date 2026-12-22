import { getText, HttpError } from './net.js';

export class RobotsError extends Error {
  constructor() {
    super('The site asks automated readers not to open this page');
  }
}

const BOT = 'topicnewsreader';

export function parseRobots(text) {
  const groups = [];
  let group = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!lastWasAgent) groups.push((group = { agents: [], rules: [] }));
      group.agents.push(m[2].toLowerCase());
      lastWasAgent = true;
      continue;
    }
    if (key === 'allow' || key === 'disallow') {
      lastWasAgent = false;
      if (group && m[2]) group.rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  const own = groups.filter((g) => g.agents.includes(BOT));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  const sitemaps = [...text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  return { rules, sitemaps };
}

export function isAllowed({ rules }, url) {
  const { pathname, search } = new URL(url);
  const target = pathname + search;
  let best = null;
  for (const rule of rules) {
    const pattern = rule.path
      .replace(/[.+?^{}()|[\]\\]/g, '\\$&')
      .replace(/\$(?!$)/g, '\\$')
      .replace(/\*+/g, '.*');
    if (!new RegExp(`^${pattern}`).test(target)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best ? best.allow : true;
}

// One checker per refresh: remembers each site's rules while it runs.
export function robotsChecker() {
  const cache = new Map();
  const load = (origin) => {
    if (!cache.has(origin)) {
      cache.set(origin, getText(`${origin}/robots.txt`, { timeout: 8000 })
        .then((r) => parseRobots(r.text))
        .catch((err) => {
          // No rules file means everything is allowed.
          if (err instanceof HttpError && err.status < 500) return { rules: [], sitemaps: [] };
          throw err;
        }));
    }
    return cache.get(origin);
  };
  const check = async (url) => {
    if (!isAllowed(await load(new URL(url).origin), url)) throw new RobotsError();
  };
  return { check, rulesFor: (url) => load(new URL(url).origin) };
}
