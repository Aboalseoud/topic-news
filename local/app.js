/* The local version: one HTML file, no server. normalize/matchArticle/toBlocks
   and friends come from lib/match.js and lib/blocks.js, added by build.mjs. */

const SHELL = document.documentElement.outerHTML;
const embedded = JSON.parse(document.getElementById('data').textContent);
const KEY = `topic-news:${embedded.id}`;
const STALE = 30 * 60e3;
const root = document.getElementById('app');

let canStore = true;
let state = embedded;
try {
  state = combine(JSON.parse(localStorage.getItem(KEY)), embedded);
  localStorage.setItem('topic-news:test', '1');
  localStorage.removeItem('topic-news:test');
} catch {
  canStore = false;
}
withLanguages(state.edits?.rows);
let unsaved = false;

// Adds what is new in this file to what the browser kept from an earlier one.
// Topics changed or deleted here stay the way the person left them.
function combine(kept, file) {
  if (!kept) return { ...file, known: file.topics.map((t) => t.id) };
  // A topic of someone else that is no longer visible to everyone.
  const gone = new Set(kept.topics.filter((t) => t.shared && !t.edited && !file.topics.some((f) => f.id === t.id)).map((t) => t.id));
  const known = [...new Set([...(kept.known ?? []).filter((id) => !gone.has(id)), ...file.topics.map((t) => t.id)])];
  const topics = kept.topics.filter((t) => !gone.has(t.id)).map((t) => {
    const fresh = file.topics.find((f) => f.id === t.id);
    // The owner's topic, changed since then in another browser.
    if (fresh?.shared && t.sharedAt && !t.toShare && fresh.sharedAt > t.sharedAt) return { ...fresh, checkedAt: null };
    if (fresh?.shared && t.edited) return t;
    if (!fresh || !t.edited) return fresh ? { ...fresh, checkedAt: t.checkedAt, status: { ...fresh.status, ...t.status } } : t;
    // Channels that were added on GitHub since then also come to an edited topic.
    const channels = fresh.sites.filter((s) => Channels.channelLink(s));
    const added = channels.filter((s) => !(t.channels ?? []).includes(s) && !t.sites.some((o) => Channels.channelLink(o) === s));
    return { ...t, channels, sites: [...t.sites, ...added] };
  });
  topics.push(...file.topics.filter((t) => !(kept.known ?? []).includes(t.id) && !kept.topics.some((k) => k.id === t.id)));
  const have = new Set(kept.articles.map((a) => `${a.topic} ${a.url}`));
  const ids = new Set(topics.map((t) => t.id));
  const added = file.articles.filter((a) => ids.has(a.topic) && !have.has(`${a.topic} ${a.url}`));
  return { ...file, costs: kept.costs ?? file.costs, edits: kept.edits ?? file.edits, rate: kept.rate ?? file.rate, sent: kept.sent, hide: kept.hide, known, topics, articles: [...kept.articles.filter((a) => ids.has(a.topic)), ...added] };
}

function save() {
  unsaved = true;
  if (!canStore) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, auto: undefined })); // auto comes with every file.
    unsaved = false;
  } catch {
    canStore = false;
  }
}

// ---- small helpers ----

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
const host = (url) => new URL(url).hostname.replace(/^www\./, '');
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date');
const moment = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const bare = (t) => t.replace(/^["“”]|["“”]$/g, '');
const unique = (terms) => terms.map(bare).filter((t, i, all) => all.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i);
const rules = (t) => ({ must_terms: t.must, any_terms: t.any, exclude_terms: t.exclude });
const articleText = (a) => (a.text ??= blocksText(a.blocks ?? []));

function matches(topic) {
  const dir = topic.sort === 'oldest' ? 1 : -1;
  return state.articles
    .filter((a) => a.topic === topic.id)
    .map((a) => ({ a, found: matchArticle(rules(topic), { title: a.title, excerpt: a.excerpt, text: articleText(a) }) }))
    .filter((m) => m.found)
    .sort((x, y) => (x.a.date ? 0 : 1) - (y.a.date ? 0 : 1) || dir * (Date.parse(x.a.date) - Date.parse(y.a.date)));
}

// ---- reading websites from the file ----

function fromHtml(html, base) {
  const doc = new DOMParser().parseFromString(`<div>${html ?? ''}</div>`, 'text/html');
  return { text: clean(doc.body.textContent), blocks: toBlocks(doc.body, base) };
}

async function wordpress(origin, params) {
  const url = `${origin}/wp-json/wp/v2/posts?${new URLSearchParams({ per_page: '50', _fields: 'link,date_gmt,title,excerpt,content', ...params })}`;
  const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(40000) });
  if (!res.ok) throw new Error('closed');
  const posts = await res.json();
  if (!Array.isArray(posts)) throw new Error('closed');
  return posts.flatMap((p) => {
    let link;
    try {
      link = new URL(p.link);
    } catch {
      return [];
    }
    if (!/^https?:$/.test(link.protocol)) return [];
    return [{
      url: link.href,
      title: fromHtml(p.title?.rendered).text,
      excerpt: fromHtml(p.excerpt?.rendered).text.slice(0, 600),
      date: (parseDate(p.date_gmt ? `${p.date_gmt}Z` : null) ?? dateFromUrl(link.href))?.toISOString() ?? null,
      blocks: fromHtml(p.content?.rendered, link.href).blocks,
    }];
  });
}

// Articles the GitHub job collected, for sites a browser can't read directly.
async function collected() {
  const res = await fetch(state.source, { credentials: 'omit', signal: AbortSignal.timeout(40000) });
  if (!res.ok) throw new Error('missing');
  return res.json();
}

const checking = new Set();
const opened = new Set(); // Topics checked since the page was loaded.

async function check(topic, byHand) {
  if (checking.has(topic.id)) return;
  checking.add(topic.id);
  opened.add(topic.id);
  if (byHand && (topic === dashboardTopic() || topicsToSend().any)) startJob();
  if (channelsOf(topic).length) {
    // Then the videos are read again too.
    collectedVideos.at = 0;
    for (const d of direct.values()) d.at = 0;
  }
  render();
  let shared;
  const known = new Map(state.articles.filter((a) => a.topic === topic.id).map((a) => [a.url, a]));
  const add = (items) => {
    for (const { text, topic: from, ...item } of items) {
      if (known.has(item.url)) continue;
      known.set(item.url, item);
      state.articles.push({ ...item, topic: topic.id });
    }
  };
  await Promise.all(topic.sites.filter((s) => !Channels.isYouTube(s)).map(async (site) => {
    const { origin } = new URL(site);
    const status = (topic.status[site] ??= {});
    try {
      const items = await wordpress(origin, {});
      for (const search of searchQueries(rules(topic))) items.push(...await wordpress(origin, { search, orderby: 'relevance' }));
      add(items);
      status.live = true;
      status.at = Date.now();
      // Their launch articles go into the table. Trouble there must not stop the news.
      if (topic === dashboardTopic()) await readLaunches(site).catch(() => {});
    } catch {
      status.live = false;
      status.collected = false;
      try {
        const data = await (shared ??= collected());
        const times = data.topics.flatMap((t) => Object.entries(t.status)).filter(([url, s]) => host(url) === host(site) && s.at).map(([, s]) => s.at);
        if (times.length) {
          add(data.articles.filter((a) => host(a.url) === host(site)));
          status.collected = true;
          status.at = Math.max(...times);
        }
        if (Date.parse(data.dashboard?.reviewed) > (Date.parse(state.dashboard?.reviewed) || 0)) state.dashboard = data.dashboard;
        if (Date.parse(data.auto?.updated) > (Date.parse(state.auto?.updated) || 0)) state.auto = data.auto;
      } catch {
        // Offline, or nothing collected yet: the saved articles stay.
      }
    }
  }));
  topic.checkedAt = Date.now();
  // Keep every match, and enough of the rest for later keyword changes.
  const keep = new Set(matches(topic).map((m) => m.a));
  const rest = state.articles.filter((a) => a.topic === topic.id && !keep.has(a)).sort((x, y) => (Date.parse(y.date) || 0) - (Date.parse(x.date) || 0));
  const drop = new Set(rest.slice(200));
  state.articles = state.articles.filter((a) => !drop.has(a));
  checking.delete(topic.id);
  save();
  render();
}

// ---- saving a copy that contains everything ----

function saveCopy() {
  const doc = new DOMParser().parseFromString(SHELL, 'text/html');
  const data = { ...state, rate: undefined, sent: undefined, hide: undefined, id: `${Date.now()}`, articles: state.articles.map(({ text, ...a }) => a) };
  doc.getElementById('data').textContent = JSON.stringify(data).replace(/</g, '\\u003c');
  const url = URL.createObjectURL(new Blob([`<!DOCTYPE html>\n${doc.documentElement.outerHTML}`], { type: 'text/html' }));
  const link = el('a', { href: url, download: `topic-news-${new Date().toISOString().slice(0, 10)}.html` });
  document.body.append(link);
  link.click();
  link.remove();
  unsaved = false;
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}

// ---- screens ----

let show = 'all';
const back = (href, label) => el('a', { class: 'back', href, dir: 'auto' }, label);

function home() {
  return [
    el('header', { class: 'top' }, el('h1', {}, 'Your topics'), el('a', { class: 'button', href: '#/new' }, 'New topic')),
    jobLine(),
    !state.topics.length && el('p', { class: 'empty' }, 'No topics yet. Create one, then add its websites and keywords.'),
    el('ul', { class: 'rows' }, state.topics.map((t) => {
      const n = matches(t).length;
      const channels = channelsOf(t).length;
      const websites = t.sites.length - channels;
      return el('li', {}, el('a', { class: 'row', href: `#/topic/${t.id}` },
        el('strong', { dir: 'auto' }, t.name),
        el('span', { class: 'meta' }, [websites && `${count(n, 'article')} from ${count(websites, 'website')}`, channels && count(channels, 'YouTube channel')].filter(Boolean).join(', '))));
    })),
    el('section', { class: 'foot' },
      el('button', { class: 'button quiet', type: 'button', onclick: saveCopy }, 'Save a copy'),
      el('p', { class: 'hint' }, canStore
        ? 'Your changes are kept in this browser. A saved copy is a new file with your topics and articles inside.'
        : 'This browser does not keep changes made in a local file. Save a copy to keep new topics and articles, and open that copy next time.')),
  ];
}

function siteStatus(topic, site) {
  if (Channels.channelLink(site)) return channelStatus(site);
  const s = topic.status[site] ?? {};
  if (s.live) return el('span', { class: 'meta' }, `Updates live, last read ${moment(s.at)}`);
  if (s.collected) return el('span', { class: 'meta' }, `Updates every few hours, last read ${moment(s.at)}`);
  if (s.at) return el('span', { class: 'meta' }, `${s.live === false ? 'Could not be read from here. ' : ''}Showing articles saved ${moment(s.at)}`);
  if (s.live === false) return el('span', { class: 'error' }, 'Could not be read. The site may not allow it from a local file, or you are offline.');
  return el('span', { class: 'meta' }, 'Not read yet');
}

function topicScreen(topic) {
  const all = matches(topic);
  const channels = channelsOf(topic);
  const websites = topic.sites.length - channels.length;
  if (!websites && show !== 'dashboard') show = 'videos';
  if (!channels.length && show === 'videos') show = 'all';
  const videos = channels.length > 0 && show === 'videos';
  const keywords = topic.must.length + topic.any.length > 0;
  const headline = all.filter((m) => headlineMatches(rules(topic), m.a.title));
  const shown = show === 'headline' && keywords ? headline : all;
  const hasTable = state.dashboard?.rows.length > 0 && state.dashboard.topic === topic.name;
  const table = hasTable && show === 'dashboard';
  const filter = [
    topic.must.length && `must include ${unique(topic.must).join(' and ')}`,
    topic.any.length && `${topic.must.length ? 'and ' : 'has '}${unique(topic.any).join(' or ')}`,
    topic.exclude.length && `without ${unique(topic.exclude).join(' or ')}`,
  ].filter(Boolean).join(', ');
  const busy = checking.has(topic.id);
  const tab = (id, label, n) => el('button', { type: 'button', 'aria-pressed': String(show === id), onclick: () => { show = id; render(); } }, n == null ? label : `${label} (${n})`);
  return [
    back('#/', 'Topics'),
    el('header', { class: 'top' }, el('h1', { dir: 'auto' }, topic.name), el('a', { class: 'button quiet', href: `#/edit/${topic.id}` }, 'Edit')),
    el('p', { class: 'meta', dir: 'auto' }, !websites ? 'All videos, newest first.' : `${filter ? `Filter: ${filter}` : 'No keywords, so every article is shown'}. ${topic.sort === 'oldest' ? 'Oldest' : 'Newest'} first.`),
    el('div', { class: 'refresh' },
      el('span', { role: 'status' }, busy ? 'Checking the websites…' : topic.checkedAt ? `Checked ${moment(topic.checkedAt)}` : 'Not checked yet'),
      el('button', { class: 'link', type: 'button', disabled: busy, onclick: () => check(topic, true) }, 'Check now')),
    jobLine(), waitingNote(topic), sharingNote(topic),
    (hasTable || channels.length > 0 || (keywords && all.length > 0)) && el('div', { class: 'tabs' }, websites > 0 && tab('all', keywords ? 'All mentions' : 'All articles', all.length), websites > 0 && keywords && tab('headline', 'In the headline', headline.length), channels.length > 0 && tab('videos', 'Videos'), hasTable && tab('dashboard', 'Dashboard')),
    videos && videosView(topic),
    table && el('div', { class: 'dashboard' }, dashboardView(topic, () => render())),
    !table && !videos && !shown.length && !busy && el('p', { class: 'empty' }, all.length ? 'No headline has these keywords. See All mentions.' : 'No articles match. Check the websites below, or loosen the keywords with Edit.'),
    !table && !videos && el('ul', { class: 'rows' }, shown.slice(0, 200).map(({ a }) => el('li', {}, el('a', { class: 'row', href: `#/article/${topic.id}/${encodeURIComponent(a.url)}` },
      el('span', { class: 'meta' }, `${day(a.date)} · ${host(a.url)}`),
      el('strong', { dir: 'auto' }, a.title || a.url),
      a.excerpt && el('span', { class: 'excerpt', dir: 'auto' }, a.excerpt))))),
    el('section', { class: 'sites' }, el('h2', {}, 'Websites'), el('ul', {}, topic.sites.map((s) => el('li', {},
      el('a', { href: s, target: '_blank', rel: 'noreferrer' }, Channels.channelLink(s) ? channelIn(s)?.name ?? shortLink(s) : host(s)), ' ', siteStatus(topic, s))))),
    videos && videoTerms(),
  ];
}

function articleScreen(topic, url) {
  const a = state.articles.find((x) => x.topic === topic.id && x.url === url);
  if (!a) return missing();
  const found = matchArticle(rules(topic), { title: a.title, excerpt: a.excerpt, text: articleText(a) }) ?? [];
  let blocks = a.blocks ?? [];
  if (blocks[0]?.text?.trim().toLowerCase() === a.title.trim().toLowerCase()) blocks = blocks.slice(1);
  return [
    back(`#/topic/${topic.id}`, topic.name),
    el('article', {},
      el('h1', { dir: 'auto' }, a.title || a.url),
      el('p', { class: 'meta' }, `${day(a.date)} · ${host(a.url)}${found.length ? ` · matches ${unique(found).join(', ')}` : ''}`),
      el('p', {}, el('a', { class: 'button', href: a.url, target: '_blank', rel: 'noreferrer' }, 'Open the original')),
      el('div', { class: 'body' }, articleText(a)
        ? blocks.map((b) => {
          if (b.type === 'img') return el('img', { src: b.src, alt: b.text, loading: 'lazy', referrerpolicy: 'no-referrer' });
          const tag = { h: 'h2', quote: 'blockquote' }[b.type] ?? 'p';
          return el(tag, { dir: 'auto', class: { li: 'bullet', caption: 'caption', row: 'tablerow' }[b.type] }, b.text);
        })
        : [a.excerpt && el('p', { dir: 'auto' }, a.excerpt), el('p', { class: 'empty' }, "The full text isn't available here. Open the original to read it.")])),
  ];
}

function sitesFrom(input) {
  const urls = new Set();
  for (const part of input.split(/[\s,،]+/).filter(Boolean)) {
    let url;
    try {
      url = new URL(/^[a-z]+:\/\//i.test(part) ? part : `https://${part}`);
    } catch { /* reported below */ }
    if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) throw new Error(`"${part}" is not a website address`);
    url.hash = '';
    if (Channels.isYouTube(url) && !Channels.channelLink(url)) throw new Error(`"${part}" is not the link of a YouTube channel. It looks like https://www.youtube.com/@name`);
    urls.add(Channels.channelLink(url) ?? url.href);
  }
  if (!urls.size) throw new Error('Add at least one website');
  return [...urls].slice(0, 20);
}

function formScreen(topic) {
  const lines = (v) => (v ?? []).join('\n');
  const area = (name, label, hint, value, rows, extra = {}) => {
    const field = el('textarea', { name, rows, dir: 'auto', ...extra });
    field.value = value;
    return el('label', {}, label, el('span', { class: 'hint' }, hint), field);
  };
  const error = el('p', { class: 'error', role: 'alert' });
  const submit = (event) => {
    event.preventDefault();
    const f = Object.fromEntries(new FormData(event.target));
    try {
      const name = f.name.trim();
      if (!name) throw new Error('Give the topic a name');
      const values = { name, sites: sitesFrom(f.sites), must: parseTerms(f.must), any: parseTerms(f.any), exclude: parseTerms(f.exclude), sort: f.sort };
      const saved = topic ?? { id: `t${Date.now()}`, status: {} };
      Object.assign(saved, values, { checkedAt: null, edited: true });
      if (!siteTopic(saved)) setShared(saved, f.shared === 'on');
      if (!topic) state.topics.push(saved);
      const hosts = new Set(saved.sites.map(host));
      state.articles = state.articles.filter((a) => a.topic !== saved.id || hosts.has(host(a.url)));
      save();
      show = 'all';
      location.hash = `#/topic/${saved.id}`;
      if (topicsToSend().any) startJob();
    } catch (err) {
      error.textContent = err.message;
    }
  };
  const option = (value, label) => el('option', { value, selected: topic?.sort === value }, label);
  return [
    back(topic ? `#/topic/${topic.id}` : '#/', topic ? topic.name : 'Topics'),
    el('header', { class: 'top' }, el('h1', {}, topic ? 'Edit topic' : 'New topic')),
    el('form', { class: 'form', onsubmit: submit },
      el('label', {}, 'Topic name', el('input', { name: 'name', dir: 'auto', maxlength: 80, required: true, value: topic?.name ?? '' })),
      area('sites', 'Websites', 'One address per line. For a YouTube channel, use its link, such as https://www.youtube.com/@name.', lines(topic?.sites), 4, { inputmode: 'url', autocapitalize: 'none', spellcheck: 'false', required: true }),
      area('must', 'Must include all of these', 'Every article shown has each of these keywords. One per line.', lines(topic?.must), 2, { placeholder: 'Example: BYD' }),
      area('any', 'Include at least one of these', 'One of them is enough. Good for other names of the same thing.', lines(topic?.any), 4, { placeholder: 'Example:\nYuan Up\nSeagull' }),
      area('exclude', 'Exclude', 'Articles with any of these are hidden', lines(topic?.exclude), 2),
      el('p', { class: 'hint' }, 'Put a keyword in "quotes" to match capital letters exactly. Leave all keywords empty to see every article.'),
      el('label', {}, 'Order', el('select', { name: 'sort' }, option('newest', 'Newest first'), option('oldest', 'Oldest first'))),
      !siteTopic(topic) && el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'shared', checked: Boolean(topic?.shared) }), 'Visible to everyone'),
      !siteTopic(topic) && el('p', { class: 'hint' }, 'Every visitor of this website then sees this topic with its name, websites, keywords, articles and videos. Only the owner of the website can switch this on or off, with their GitHub key.'),
      error,
      el('button', { class: 'button' }, 'Save topic')),
    topic && topic.name === state.dashboard?.topic && pdfSection(topic),
    topic && el('details', { class: 'danger' }, el('summary', {}, 'Delete this topic'),
      el('p', {}, `This removes the topic and its saved articles${topic.shared && githubKey ? ', also for everyone else' : ''}. It can't be undone.`),
      el('button', { class: 'button red', type: 'button', onclick: () => {
        if (githubKey) setShared(topic, false);
        state.known = [...new Set([...(state.known ?? []), topic.id])]; // So that a later file does not bring it back.
        state.topics = state.topics.filter((t) => t !== topic);
        state.articles = state.articles.filter((a) => a.topic !== topic.id);
        save();
        location.hash = '#/';
        if (topicsToSend().any) startJob();
      } }, `Delete ${topic.name}`)),
  ];
}

const missing = () => [el('h1', {}, 'Not found'), el('p', {}, "This page doesn't exist or was deleted."), el('a', { class: 'button', href: '#/' }, 'Go to your topics')];

let screen = null;
const scrolls = new Map();

function render(force) {
  const [, page, id, rest] = location.hash.match(/^#\/(\w+)(?:\/([^/]+))?(?:\/(.+))?$/) ?? [];
  const topic = state.topics.find((t) => t.id === id);
  // A finished check must not wipe a form that is being filled in.
  if (screen === location.hash && ['new', 'edit', 'row', 'sources', 'pdf', 'video'].includes(page) && !force) return;
  const sheet = root.querySelector('.sheet');
  if (sheet) Object.assign(picks, { left: sheet.scrollLeft, top: sheet.scrollTop });
  if (page === 'topic' && topic && rest && openView(rest)) show = 'dashboard';
  const view = !page ? home() : page === 'new' ? formScreen() : !topic ? missing()
    : page === 'topic' ? topicScreen(topic) : page === 'edit' ? formScreen(topic) : page === 'row' ? rowScreen(topic, decodeURIComponent(rest ?? 'new')) : page === 'sources' ? sourcesScreen(topic) : page === 'pdf' ? pdfScreen(topic, rest) : page === 'video' ? videoScreen(topic, rest) : page === 'article' ? articleScreen(topic, decodeURIComponent(rest ?? '')) : missing();
  const changed = screen !== location.hash;
  if (changed && screen != null) scrolls.set(screen, lastScroll);
  screen = location.hash;
  const focused = !changed && document.activeElement?.id;
  root.replaceChildren(...view.flat().filter(Boolean));
  if (focused && document.activeElement?.id !== focused) document.getElementById(focused)?.focus({ preventScroll: true });
  root.classList.toggle('wide', Boolean(root.querySelector('.sheet')));
  root.querySelector('.sheet')?.scrollTo(picks.left, picks.top);
  if (changed) {
    window.scrollTo(0, page === 'topic' || !page ? scrolls.get(screen) ?? 0 : 0);
    if (page === 'topic' && topic && (!opened.has(topic.id) || Date.now() - (topic.checkedAt ?? 0) > STALE)) check(topic);
  }
}

let lastScroll = 0;
window.addEventListener('scroll', () => { if (screen === location.hash) lastScroll = window.scrollY; }, { passive: true });
window.addEventListener('hashchange', () => render());
window.addEventListener('beforeunload', (e) => { if (unsaved) e.preventDefault(); });
render();
loadPdfs();
loadPageCars();
resumeJob();
