/* What a person adds on the page also fills the dashboard:
   - news websites that a browser may read are searched here for launch articles;
   - all other links go to the update job, which "Check now" starts with the
     person's own GitHub key. */

const dashboardTopic = () => state.topics.find((t) => t.name === state.dashboard?.topic);
const sameSite = (a, b) => host(a) === host(b);

// ---- launch articles, read by this page ----

const carStore = storeIn('topic-news-cars', 'articles'); // address → { id, title, date, row }
const pageCars = new Map();
const CAR_SEARCHES = ['launches yuan', 'launched CLTC kWh']; // The same as the job's.
const CAR_PAGES = 40;

async function sourceId(url) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url)));
  return `a${[...hash].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 10)}`; // As the job names it.
}

async function readLaunches(site) {
  const { origin } = new URL(site);
  const covered = state.auto?.news?.some((url) => sameSite(url, site)); // Then the job has the older ones.
  const deep = !covered && ![...pageCars.keys()].some((url) => sameSite(url, site));
  let added = 0;
  for (const search of CAR_SEARCHES) {
    for (let page = 1; page <= (deep ? CAR_PAGES : 1); page++) {
      const items = await wordpress(origin, { search, orderby: 'date', page }).catch((err) => { if (page === 1) throw err; return []; });
      for (const item of items) {
        if (!item.date || pageCars.has(item.url) || !Specs.isLaunch(item.title)) continue;
        const read = { id: await sourceId(item.url), title: item.title, date: item.date, row: Specs.readSpecs({ title: item.title, text: blocksText(item.blocks), date: item.date }) };
        pageCars.set(item.url, read);
        carStore('readwrite', (s) => s.put(read, item.url)).catch(() => {});
        if (read.row) added++;
      }
      if (items.length < 50) break;
    }
  }
  return added;
}

// The rows of those articles, without the cars that the table already has.
let pageRowsFor = null;
function pageRows() {
  const topic = dashboardTopic();
  const sites = (topic?.sites ?? []).filter((s) => !Channels.isYouTube(s));
  const key = [pageCars.size, state.auto?.updated, ...sites].join('|');
  if (pageRowsFor?.key === key) return pageRowsFor;
  const upTo = Date.parse(state.auto?.updated) || 0;
  const news = state.auto?.news ?? [];
  const articles = [...pageCars].filter(([url, a]) => a.row && sites.some((s) => sameSite(s, url)) && !(Date.parse(a.date) < upTo - 864e5 && news.some((s) => sameSite(s, url))));
  const car = (r) => [r.company, r.model, r.year?.v].join('|').toLowerCase();
  const known = new Set([...(state.dashboard?.rows ?? []), ...(state.auto?.rows ?? [])].map(car));
  const sources = {};
  const rows = Specs.specTable(articles.map(([url, a]) => ({ url, ...a }))).filter((r) => !known.has(car(r))).map(({ from, yuan, rate, ...row }) => {
    for (const c of Object.values(row)) {
      if (!c?.s) continue;
      const a = pageCars.get(c.s);
      sources[a.id] = { url: c.s, name: host(c.s), date: a.date, title: a.title };
      c.s = a.id;
    }
    return row;
  });
  return (pageRowsFor = { key, rows, sources });
}

async function loadPageCars() {
  try {
    const [urls, all] = [await carStore('readonly', (s) => s.getAllKeys()), await carStore('readonly', (s) => s.getAll())];
    urls.forEach((url, i) => { if (!pageCars.has(url)) pageCars.set(url, all[i]); });
    // The table that an earlier "Check now" brought can be newer than this file.
    const auto = await autoStore('readonly', (s) => s.get('auto'));
    if (Date.parse(auto?.updated) > (Date.parse(state.auto?.updated) || 0)) state.auto = auto;
    if (urls.length || auto) render();
  } catch { /* This browser keeps nothing. */ }
}

// ---- the update job ----

const [, OWNER, REPO] = new URL(embedded.source).pathname.match(/^\/([^/]+)\/([^/]+)/);
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const JOB = `${API}/actions/workflows/update.yml`;
const GITHUB_KEY = 'topic-news:github-key'; // Not in the state, so a saved copy never holds the key.
const JOB_PLACE = 'topic-news:job';
const JOB_LIMIT = 20 * 60e3;
const autoStore = storeIn('topic-news-table', 'latest');
let githubKey = null;
let githubDraft = '';
let githubError = '';
const job = { running: false, text: '', error: false };
try {
  githubKey = localStorage.getItem(GITHUB_KEY);
} catch { /* This browser keeps nothing. */ }

function setGithubKey(key) {
  githubKey = key;
  githubError = '';
  try {
    if (key) localStorage.setItem(GITHUB_KEY, key);
    else localStorage.removeItem(GITHUB_KEY);
  } catch { /* Then it works until the page is closed. */ }
}

const ownPages = () => Object.entries(state.edits?.sources ?? {}).filter(([id, s]) => s.url && !Channels.isYouTube(s.url) && !state.edits.removed?.includes(id)).map(([, s]) => new URL(s.url).href.split('#')[0]);

// ---- topics that everyone can see ----

// A topic of the website itself, such as the one with the dashboard.
const siteTopic = (topic) => Boolean(topic && state.auto?.siteTopics?.includes(topic.id));

// toShare and hide hold the time of a change that the job still has to make.
function setShared(topic, on) {
  const was = state.auto?.topics?.[topic.id] || topic.shared;
  state.hide = (state.hide ?? []).filter((h) => h.id !== topic.id);
  if (!on && was) state.hide.push({ id: topic.id, at: Date.now() });
  topic.shared = on;
  if (on) topic.toShare = Date.now();
  else { delete topic.toShare; delete topic.sharedAt; }
}

function topicsToSend() {
  const topics = state.topics.filter((t) => t.shared && t.toShare);
  const hide = (state.hide ?? []).map((h) => h.id);
  return { topics, hide, any: topics.length + hide.length > 0 };
}

// After the job: what was sent before it began is done.
function topicsDone(since) {
  const done = state.topics.filter((t) => t.toShare && t.toShare <= since && state.auto.topics?.[t.id]);
  for (const t of done) { delete t.toShare; t.sharedAt = state.auto.topics[t.id]; }
  const hidden = (state.hide ?? []).filter((h) => h.at <= since).length;
  state.hide = (state.hide ?? []).filter((h) => h.at > since);
  return [done.length && `${done.map((t) => t.name).join(', ')}: visible to everyone within about 10 minutes.`, hidden && `${count(hidden, 'topic')} no longer visible to everyone, within about 10 minutes.`].filter(Boolean).join(' ');
}

function sharingNote(topic) {
  const waits = topic.toShare || topicsToSend().hide.includes(topic.id);
  if (!waits) return topic.shared && githubKey ? el('p', { class: 'meta' }, 'Visible to everyone.') : null;
  if (job.running) return null; // Its own line says so.
  if (githubKey && !githubError) return el('p', { class: 'meta' }, `${topic.shared ? 'Not visible to everyone yet' : 'Still visible to everyone'}. Press Check now to send the change.`);
  // Most likely a visitor, who changed a public topic for themselves.
  if (state.auto?.topics?.[topic.id]) return el('details', {}, el('summary', { class: 'meta' }, 'Your changes to this topic are only in this browser'), el('p', {}, 'If you own this website, save your GitHub key to make the same change for everyone.'), githubForm());
  return el('div', {}, el('p', {}, topic.shared ? 'To make this topic visible to everyone, save your GitHub key here once.' : 'To hide this topic from everyone, save your GitHub key here once.'), githubForm());
}

// The links that the job doesn't have yet, and those it should forget.
function linksToSend() {
  const topic = dashboardTopic();
  const auto = state.auto ?? {};
  const news = (topic?.sites ?? []).filter((s) => !Channels.isYouTube(s) && !auto.news?.some((url) => sameSite(url, s)));
  const channels = (topic ? channelsOf(topic).map(Channels.channelLink) : []).filter((c) => !auto.channels?.includes(c)); // Those of other topics go with their topic.
  const pages = [...new Set(ownPages())].filter((url) => !auto.links?.[url] || auto.links[url].error);
  const now = new Set([...state.topics.flatMap((t) => t.sites), ...ownPages()]);
  const remove = (state.sent ?? []).filter((url) => !now.has(url));
  return { news, channels, pages, remove, fresh: news.length + channels.length + pages.filter((url) => !auto.links?.[url]).length };
}

function say(text, error = false) {
  Object.assign(job, { text, error });
  document.getElementById('job-line')?.replaceWith(jobLine());
}
const jobLine = () => el('p', { id: 'job-line', class: job.error ? 'error' : 'meta', role: 'status', hidden: !job.text }, job.text);

async function github(url, options = {}) {
  const res = await fetch(url, { ...options, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30000), headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${githubKey}` } });
  if (res.ok) return res.status === 204 ? null : res.json();
  const err = new Error('GitHub could not start the update. Try again in a few minutes.');
  if (res.status === 401) err.key = 'GitHub does not accept this key. It may have expired, or a part of it is missing.';
  else if (res.status === 403 || res.status === 404) err.key = `This key may not start the update. It needs the repository ${REPO} and the permission "Actions: Read and write".`;
  else if (res.status === 422) err.message = 'The update job does not take links yet. Its last setup step on GitHub is still missing.';
  throw err;
}

const latestRun = async () => (await github(`${JOB}/runs?event=workflow_dispatch&per_page=1`)).workflow_runs[0];

async function startJob() {
  if (job.running || !githubKey) return;
  const { fresh, ...links } = linksToSend();
  const { topics, hide, any } = topicsToSend();
  const nothingNew = !fresh && !links.remove.length && !any;
  if (nothingNew && Date.now() - (Date.parse(state.auto?.updated) || 0) < 10 * 60e3) return;
  job.running = true;
  say(any ? 'Sending your topics to the update job…' : fresh ? `Sending ${count(fresh, 'new link')} to the update job…` : 'Starting the update job…');
  try {
    const before = (await latestRun())?.id ?? 0;
    const topic = dashboardTopic();
    const sent = { news: topic ? { [topic.name]: links.news } : {}, channels: links.channels, pages: links.pages, remove: links.remove, topics: topics.map((t) => ({ id: t.id, name: t.name, websites: t.sites, must: t.must, any: t.any, exclude: t.exclude, sort: t.sort })), hide };
    const since = Date.now();
    await github(`${JOB}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: { links: JSON.stringify(sent) } }) });
    state.sent = [...new Set([...(state.sent ?? []), ...links.news, ...links.channels, ...links.pages])].filter((url) => !links.remove.includes(url));
    save();
    const started = { before, at: Date.now(), since, fresh, topics: any };
    try { localStorage.setItem(JOB_PLACE, JSON.stringify(started)); } catch { /* Then a reload forgets it. */ }
    await followJob(started);
  } catch (err) {
    failed(err);
  }
}

function failed(err) {
  job.running = false;
  if (err.key) {
    githubError = err.key;
    say(`${err.key} Enter a new one.`, true);
    render();
  } else say(err.name === 'TypeError' || err.name === 'TimeoutError' ? 'GitHub could not be reached. Try Check now again.' : err.message, true);
}

function forgetJob() {
  try { localStorage.removeItem(JOB_PLACE); } catch { /* Nothing was kept. */ }
}

async function followJob({ before, at, since = 0, fresh, topics }) {
  job.running = true;
  const minutes = () => Math.max(1, Math.round((Date.now() - at) / 60e3));
  for (let trouble = 0; ;) {
    if (Date.now() - at > JOB_LIMIT) { forgetJob(); throw new Error('The update takes longer than usual. Its results will be here at the next visit.'); }
    say(`The update job is ${topics ? 'updating the topics that everyone sees' : fresh ? 'reading your links' : 'reading the websites'}. This takes about 3 to 5 minutes (${minutes()} min so far). You can keep using the page.`);
    await new Promise((done) => { setTimeout(done, 10e3); });
    let run;
    try {
      run = await latestRun();
      trouble = 0;
    } catch (err) {
      if (err.key || ++trouble > 5) throw err;
      continue;
    }
    if (!(run?.id > before) || run.status !== 'completed') continue;
    forgetJob();
    if (run.conclusion !== 'success') throw new Error(run.conclusion === 'cancelled' ? 'Another update took its place. Press Check now again.' : 'The update job stopped with a mistake. The table stays as it was.');
    break;
  }
  await takeResults(since);
  job.running = false;
  // Something that changed in the meantime.
  if (topicsToSend().any && Math.max(...topicsToSend().topics.map((t) => t.toShare), ...(state.hide ?? []).map((h) => h.at)) > since) startJob();
}

async function takeResults(since) {
  const had = new Set((state.auto?.rows ?? []).map(rowId));
  const earlier = state.auto?.links ?? {};
  // The newest version by its own address: the usual one can be some minutes old.
  const version = await fetch(`${API}/commits/main`, { credentials: 'omit', cache: 'no-store', headers: { accept: 'application/vnd.github.sha' }, signal: AbortSignal.timeout(30000) }).then((r) => (r.ok ? r.text() : 'main'), () => 'main');
  const at = (file) => fetch(embedded.source.replace('/main/articles.json', `/${/^[0-9a-f]{40}$/.test(version) ? version : 'main'}/${file}`), { credentials: 'omit', signal: AbortSignal.timeout(60000) }).then((r) => (r.ok ? r.json() : null));
  const [data, videos] = await Promise.all([at('articles.json'), at('videos.json').catch(() => null)]);
  if (!data) throw new Error('The update is done, but its results could not be loaded. Reload the page in a few minutes.');
  state.auto = data.auto;
  autoStore('readwrite', (s) => s.put(data.auto, 'auto')).catch(() => {});
  if (Date.parse(data.dashboard?.reviewed) > (Date.parse(state.dashboard?.reviewed) || 0)) state.dashboard = data.dashboard;
  if (videos) Object.assign(collectedVideos, { data: videos, at: Date.now(), error: false });
  for (const topic of state.topics) {
    const known = new Set(state.articles.filter((a) => a.topic === topic.id).map((a) => a.url));
    for (const { topic: from, ...a } of data.articles) if (!known.has(a.url) && topic.sites.some((s) => sameSite(s, a.url))) { known.add(a.url); state.articles.push({ ...a, topic: topic.id }); }
    for (const site of topic.sites) {
      const read = data.topics.map((t) => t.status[site]?.at).find(Boolean);
      if (read && !topic.status[site]?.live) topic.status[site] = { live: false, collected: true, at: read };
    }
  }
  const added = data.auto.rows.filter((r) => !had.has(rowId(r))).length;
  const unread = Object.entries(data.auto.links ?? {}).filter(([url, l]) => l.error && ownPages().includes(url) && earlier[url]?.at !== l.at).length;
  const changed = topicsDone(since);
  save();
  job.running = false;
  render();
  say(`Update done${changed ? `. ${changed}` : ''}${added ? `${changed ? ' ' : ': '}${count(added, 'new row')} in the dashboard.` : changed ? '' : ': no new rows.'}${unread ? ` ${count(unread, 'link')} could not be read, see Sources.` : ''}`);
}

function resumeJob() {
  try {
    const started = JSON.parse(localStorage.getItem(JOB_PLACE));
    if (!started || !githubKey) return;
    if (Date.now() - started.at > JOB_LIMIT) forgetJob();
    else followJob(started).catch(failed);
  } catch { /* Nothing was kept. */ }
}

// ---- on the screens ----

// Under "Check now": links that only wait for a key.
function waitingNote(topic) {
  const { fresh } = topic === dashboardTopic() ? linksToSend() : { fresh: 0 };
  if (githubError && topic === dashboardTopic()) return el('p', { class: 'meta' }, el('a', { href: `#/sources/${topic.id}` }, 'Enter a new GitHub key'));
  if (!fresh || githubKey) return null;
  return el('p', { class: 'meta' }, `${count(fresh, 'added link')} can only be read by the update job. `, el('a', { href: `#/sources/${topic.id}` }, 'Enter your GitHub key'), ' once, and then press Check now.');
}

function githubForm() {
  if (githubKey && !githubError) {
    return el('p', { class: 'meta' }, 'Your GitHub key is saved in this browser. Check now sends new links to the update job. ', el('button', { class: 'link', type: 'button', onclick: () => { setGithubKey(null); render(true); } }, 'Remove the key'));
  }
  const input = el('input', { type: 'password', id: 'github-key', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', dir: 'ltr', value: githubDraft, oninput: (e) => { githubDraft = e.target.value; } });
  const error = el('p', { class: 'error', role: 'alert' }, githubError);
  return el('form', { class: 'adder', onsubmit: (e) => {
    e.preventDefault();
    const key = input.value.trim();
    if (/^gh[a-z]_/.test(key)) { error.textContent = 'This key can change everything in your account. Make a "fine-grained" one that may only start updates.'; return; }
    if (!/^github_pat_\w{20,200}$/.test(key)) { error.textContent = 'This is not a GitHub key. It begins with github_pat_'; return; }
    githubDraft = '';
    setGithubKey(key);
    say('');
    render(true);
    if (topicsToSend().any) startJob();
  } },
  el('label', {}, 'GitHub key', input),
  el('p', { class: 'hint' }, 'Only the owner of this website needs this, once in each browser. With it, Check now sends added links to the update job, which reads what a browser may not. The key stays in this browser and is only sent to GitHub. Links that are sent become visible to everyone.'),
  error, el('div', {}, el('button', { class: 'button' }, 'Save the key')));
}

// What came of a link that was added as a source.
function linkResult(s) {
  if (!s.url || Channels.isYouTube(s.url)) return null;
  const result = state.auto?.links?.[new URL(s.url).href.split('#')[0]];
  if (!result) return el('span', { class: 'meta' }, githubKey ? 'Read at the next Check now' : 'Not read yet');
  if (result.error) return el('span', { class: 'error' }, `${result.error}. ${/already in the table/.test(result.error) ? '' : 'You can use Fill from a PDF, or type the values.'}`);
  return el('span', { class: 'meta' }, `${result.article ? 'Launch article' : count(result.cars, 'row')} read ${moment(result.at)}`);
}
