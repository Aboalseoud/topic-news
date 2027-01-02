/* The Videos tab: the YouTube channels of a topic. The update job collects
   them in videos.json, which is only loaded when someone opens the tab. */

// A file of the job. The website's own address comes first, because some
// networks block the other one. good(data) says whether it is enough; if not,
// the other address may have a newer one.
async function jobFile(name, good = () => true) {
  let found = null;
  let missing = false;
  const reasons = [];
  for (const url of [new URL(name, SITE).href, embedded.source.replace('articles.json', name)]) {
    try {
      const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
      if (res.status === 404) missing = true;
      if (!res.ok) { reasons.push(`${host(url)}: ${res.status}`); continue; }
      const data = await res.json();
      if (good(data)) return data;
      found ??= data;
    } catch (err) { // The next address may work.
      reasons.push(`${host(url)}: ${err.name === 'AbortError' || err.name === 'TimeoutError' ? 'no answer in time' : err.message}`);
    }
  }
  if (!found && !missing) throw new Error(reasons.join('; '));
  return found;
}
const VIDEO_PAGE = 50;
const collectedVideos = { at: 0, data: null, error: false, asking: null };
const videoPicks = { find: '', channel: '', shown: VIDEO_PAGE };

const channelsOf = (topic) => topic.sites.filter((s) => Channels.channelLink(s));
// From the job's list, or else as this browser read it.
function channelIn(address) {
  const link = Channels.channelLink(address);
  const listed = collectedVideos.data?.channels[link];
  return listed?.videos.length ? listed : direct.get(link)?.channel ?? listed;
}
const shortLink = (link) => decodeURIComponent(new URL(link).pathname.slice(1));

// ---- channels that are not on the job's list, read with the person's own key ----

const KEY_PLACE = 'topic-news:youtube-key'; // Not in the state, so a saved copy never holds the key.
const channelStore = storeIn('topic-news-videos', 'channels');
const direct = new Map(); // link → { at, channel, error, key }
let youtubeKey = null;
let keyDraft = ''; // What is typed so far, when the screen is drawn again.
try {
  youtubeKey = localStorage.getItem(KEY_PLACE);
} catch { /* This browser keeps nothing. */ }

function setKey(key) {
  youtubeKey = key;
  direct.clear();
  try {
    if (key) localStorage.setItem(KEY_PLACE, key);
    else localStorage.removeItem(KEY_PLACE);
  } catch { /* Then it works until the page is closed. */ }
}

// What YouTube answers, in words that say what to change. key: it is about the key.
function whyNot(err) {
  const text = err.message;
  if (/no channel/.test(text)) return { error: 'YouTube has no channel with this link.' };
  if (/quota/i.test(text)) return { error: 'The free daily limit of your YouTube key is used up. It starts again tomorrow.' };
  if (/key not valid|key expired/i.test(text)) return { key: true, error: 'YouTube does not accept this key. Check that you copied all of it.' };
  if (/referr?er/i.test(text)) return { key: true, error: `This key does not allow this website. Its website must be ${location.protocol.startsWith('http') ? location.origin : new URL(SITE).origin}/*` };
  if (/has not been used|is disabled|are blocked/i.test(text)) return { key: true, error: 'This key does not allow "YouTube Data API v3". Switch that on for the key.' };
  return { error: 'YouTube could not be reached.' };
}

const uncollected = (topic) => channelsOf(topic).map(Channels.channelLink).filter((link) => !collectedVideos.data?.channels[link]?.videos.length);
const waiting = (topic) => (youtubeKey ? uncollected(topic).filter((link) => !(Date.now() - direct.get(link)?.at < STALE)) : []);
const videosAreOld = (topic) => Date.now() - collectedVideos.at >= STALE || waiting(topic).length > 0;

async function readDirectly(link) {
  const key = youtubeKey;
  let kept = direct.get(link)?.channel;
  try {
    kept ??= await channelStore('readonly', (s) => s.get(link));
  } catch { /* This browser keeps nothing. */ }
  if (kept && Date.now() - kept.checked > YouTube.KEEP) kept = undefined;
  let result;
  try {
    const channel = await YouTube.readChannel(key, link, kept);
    result = { channel };
    channelStore('readwrite', (s) => s.put(channel, link)).catch(() => {});
  } catch (err) {
    result = { channel: kept, ...whyNot(err) };
  }
  if (key === youtubeKey) direct.set(link, { at: Date.now(), ...result });
}

function loadVideos(topic) {
  return collectedVideos.asking ??= (async () => {
    if (Date.now() - collectedVideos.at >= STALE) {
      try {
        // No file yet: the job has not read a channel so far.
        collectedVideos.data = await jobFile('videos.json', (data) => channelsOf(topic).every((c) => data.channels[Channels.channelLink(c)])) ?? { channels: {} };
        collectedVideos.error = false;
      } catch (err) {
        collectedVideos.error = err.message;
      }
      collectedVideos.at = Date.now();
    }
    if (collectedVideos.data) await Promise.all(waiting(topic).map(readDirectly));
  })().finally(() => { collectedVideos.asking = null; });
}

function keyForm(topic) {
  if (!collectedVideos.data || !uncollected(topic).length || collectedVideos.asking) return null;
  const refused = uncollected(topic).map((link) => direct.get(link)).find((d) => d?.key);
  if (youtubeKey && !refused) return null;
  const input = el('input', { type: 'password', id: 'youtube-key', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', dir: 'ltr', value: keyDraft, oninput: (e) => { keyDraft = e.target.value; } });
  const error = el('p', { class: 'error', role: 'alert' }, refused?.error ?? '');
  return el('form', { class: 'adder', onsubmit: (e) => {
    e.preventDefault();
    const key = input.value.trim();
    if (!/^[\w-]{20,100}$/.test(key)) { error.textContent = 'This is not a YouTube key. It is one long code of letters and numbers.'; return; }
    keyDraft = '';
    setKey(key);
    render();
  } },
  el('label', {}, 'YouTube key', input),
  el('p', { class: 'hint' }, 'A new channel needs your own free YouTube key, once in each browser. Then every channel you add shows its videos right away. The key stays in this browser and is only sent to YouTube.'),
  error, el('div', {}, el('button', { class: 'button' }, 'Save the key')));
}

const videoTime = (v) => (v.live === 'live' ? 'Live now' : v.live ? 'Planned' : v.seconds ? Channels.duration(v.seconds) : 'No duration');
// The description as its owner wrote it, with links that can be opened.
const description = (text) => el('div', { class: 'description', dir: 'auto' }, text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((part, i) => (i % 2 ? el('a', { href: part, target: '_blank', rel: 'noreferrer' }, part) : part)));

function channelStatus(link) {
  const c = channelIn(link);
  if (!collectedVideos.data) return el('span', { class: 'meta' }, 'YouTube channel, see the Videos tab');
  const own = direct.get(Channels.channelLink(link));
  if (own?.error) return el('span', { class: 'error' }, `${own.error}${c?.checked ? ` Showing the videos of ${moment(c.checked)}.` : ''}`);
  if (!c?.checked && youtubeKey) return el('span', { class: 'meta' }, 'Reading its videos from YouTube…');
  if (!c) return el('span', { class: 'meta' }, 'Needs your YouTube key, see the Videos tab');
  if (c.error) return el('span', { class: 'error' }, `Could not be read at the last update. ${c.checked ? `Showing the videos of ${moment(c.checked)}` : 'Its videos are not here yet.'}`);
  return el('span', { class: 'meta' }, `${count(c.videos.length, 'video')}, last read ${moment(c.checked)}`);
}

const notLoaded = () => (navigator.onLine === false ? 'The videos could not be loaded, because this device is offline.' : `The videos could not be loaded. Reason: ${collectedVideos.error}`);
const tryAgain = () => el('div', { class: 'actions' }, el('button', { type: 'button', class: 'button quiet', onclick: () => { Object.assign(collectedVideos, { at: 0, error: false }); render(true); } }, 'Try again'));

function videosView(topic) {
  const links = channelsOf(topic);
  const box = el('div', {});
  const draw = () => {
    if (!collectedVideos.data) return box.replaceChildren(el('p', { class: 'empty', role: 'status' }, collectedVideos.error ? notLoaded() : 'Loading the videos…'), ...(collectedVideos.error ? [tryAgain()] : []));
    const all = links.flatMap((link) => (channelIn(link)?.videos ?? []).map((v) => ({ v, link, name: channelIn(link).name })));
    if (!links.includes(videoPicks.channel)) videoPicks.channel = '';
    const list = el('ul', { class: 'rows videos' });
    const status = el('p', { class: 'meta', role: 'status' });
    const more = el('button', { type: 'button', class: 'button quiet', onclick: () => { videoPicks.shown += VIDEO_PAGE; fill(); } });
    const fill = () => {
      const words = normalize(videoPicks.find).toLowerCase().split(/\s+/).filter(Boolean);
      const found = all.filter(({ v, link }) => {
        if (videoPicks.channel && videoPicks.channel !== link) return false;
        const text = words.length ? normalize(`${v.title} ${v.about}`).toLowerCase() : '';
        return words.every((w) => text.includes(w));
      }).sort((a, b) => Date.parse(b.v.date) - Date.parse(a.v.date));
      status.textContent = `${found.length === all.length ? count(all.length, 'video') : `${found.length} of ${count(all.length, 'video')}`}, newest first`;
      more.textContent = `Show ${Math.min(VIDEO_PAGE, found.length - videoPicks.shown)} more videos (${found.length - videoPicks.shown} left)`;
      more.hidden = found.length <= videoPicks.shown;
      list.replaceChildren(...found.slice(0, videoPicks.shown).map(({ v, name }) => el('li', {}, el('a', { class: 'row video', href: `#/video/${topic.id}/${v.id}` },
        el('span', { class: 'still' }, el('img', { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: '', loading: 'lazy', width: 320, height: 180 }), el('span', { class: 'time' }, videoTime(v))),
        el('span', { class: 'about' }, el('strong', { dir: 'auto' }, v.title), el('span', { class: 'meta' }, `${day(v.date)} · ${name}`),
          v.about && el('span', { class: 'excerpt', dir: 'auto' }, v.about.slice(0, 300).replace(/\s+/g, ' ')))))));
    };
    fill();
    box.replaceChildren(...[
      all.length > 0 && el('div', { class: 'picks' },
        el('label', {}, 'Search the videos', el('input', { type: 'search', id: 'find-video', dir: 'auto', value: videoPicks.find, oninput: (e) => { Object.assign(videoPicks, { find: e.target.value, shown: VIDEO_PAGE }); fill(); } })),
        links.length > 1 && el('label', {}, 'Channel', el('select', { id: 'video-channel', onchange: (e) => { Object.assign(videoPicks, { channel: e.target.value, shown: VIDEO_PAGE }); fill(); } }, el('option', { value: '' }, 'All channels'),
          links.map((link) => el('option', { value: link, selected: link === videoPicks.channel }, channelIn(link)?.name ?? shortLink(link)))))),
      all.length > 0 && status,
      all.length > 0 && el('p', { class: 'hint' }, 'All videos of the channels are listed, without the keyword filter. Tap a video to play it and read its full description.'),
      !all.length && el('p', { class: 'empty', role: 'status' }, collectedVideos.asking || videosAreOld(topic) ? 'Reading the videos from YouTube…' : links.every((link) => channelIn(link)?.checked) ? 'These channels have no public videos.' : 'No videos to show yet. The state of each channel is below.'),
      keyForm(topic),
      list, el('div', { class: 'actions' }, more),
      youtubeKey && el('p', { class: 'hint' }, 'Your YouTube key is saved in this browser. ', el('button', { type: 'button', class: 'link', onclick: () => { setKey(null); render(); } }, 'Remove the key')),
    ].filter(Boolean));
  };
  if (collectedVideos.asking || videosAreOld(topic)) loadVideos(topic).then(() => { if (show === 'videos' && box.isConnected) render(); });
  draw();
  return [box];
}

function videoScreen(topic, id) {
  const head = [back(`#/topic/${topic.id}`, topic.name)];
  show = 'videos';
  const known = channelsOf(topic).some((l) => channelIn(l)?.videos.some((v) => v.id === id));
  if (!collectedVideos.data || (!known && videosAreOld(topic))) {
    if (!collectedVideos.error) loadVideos(topic).then(() => { if (location.hash === `#/video/${topic.id}/${id}`) render(true); });
    return [...head, el('p', { class: 'empty', role: 'status' }, collectedVideos.error ? notLoaded() : 'Loading the video…'), collectedVideos.error && tryAgain()];
  }
  const link = channelsOf(topic).find((l) => channelIn(l)?.videos.some((v) => v.id === id));
  if (!link) return missing();
  const channel = channelIn(link);
  const v = channel.videos.find((x) => x.id === id);
  // YouTube's player only works on a page with a web address, not in a file.
  const playable = !v.closed && location.protocol.startsWith('http');
  return [...head, el('article', {},
    el('h1', { dir: 'auto' }, v.title),
    el('p', { class: 'meta' }, `${day(v.date)} · ${videoTime(v)} · `, el('a', { href: link, target: '_blank', rel: 'noreferrer' }, channel.name)),
    playable ? el('div', { class: 'player' }, el('iframe', { src: `https://www.youtube.com/embed/${id}?playsinline=1&rel=0`, title: v.title, allow: 'fullscreen; encrypted-media; picture-in-picture', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' }))
      : el('p', { class: 'hint' }, v.closed ? 'The owner of this video only lets it play on YouTube.' : `YouTube's player doesn't work in a downloaded file. Open this page online to play the video here, or watch it on YouTube.`),
    el('p', {}, el('a', { class: playable ? 'button quiet' : 'button', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noreferrer' }, 'Watch on YouTube')),
    el('h2', {}, 'Description'), v.about ? description(v.about) : el('p', { class: 'hint' }, 'The owner wrote no description.'),
    el('p', { class: 'hint' }, 'Ads in the player are set by YouTube and the owner of the video.')), videoTerms()];
}

// YouTube asks pages that use its data service to show these.
const videoTerms = () => el('p', { class: 'hint' }, 'Videos come from YouTube API Services: ', el('a', { href: 'https://www.youtube.com/t/terms', target: '_blank', rel: 'noreferrer' }, "YouTube's terms"), ', ', el('a', { href: 'https://policies.google.com/privacy', target: '_blank', rel: 'noreferrer' }, "Google's privacy policy"), '.');
