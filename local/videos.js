/* The Videos tab: the YouTube channels of a topic. The update job collects
   them in videos.json, which is only loaded when someone opens the tab. */

const VIDEOS = embedded.source.replace('articles.json', 'videos.json');
const TOPICS_FILE = 'https://github.com/Aboalseoud/topic-news/edit/main/topics.json';
const VIDEO_PAGE = 50;
const collectedVideos = { at: 0, data: null, error: false, asking: null };
const videoPicks = { find: '', channel: '', shown: VIDEO_PAGE };

const channelsOf = (topic) => topic.sites.filter((s) => Channels.channelLink(s));
const channelIn = (link) => collectedVideos.data?.channels[Channels.channelLink(link)];
const shortLink = (link) => decodeURIComponent(new URL(link).pathname.slice(1));

async function loadVideos() {
  if (collectedVideos.asking || Date.now() - collectedVideos.at < STALE) return collectedVideos.asking;
  collectedVideos.asking = (async () => {
    try {
      const res = await fetch(VIDEOS, { credentials: 'omit', signal: AbortSignal.timeout(40000) });
      // No file yet: the job has not read a channel so far.
      if (!res.ok && res.status !== 404) throw new Error('closed');
      collectedVideos.data = res.ok ? await res.json() : { channels: {} };
      collectedVideos.error = false;
    } catch {
      collectedVideos.error = true;
    }
    collectedVideos.at = Date.now();
    collectedVideos.asking = null;
  })();
  return collectedVideos.asking;
}

const videoTime = (v) => (v.live === 'live' ? 'Live now' : v.live ? 'Planned' : v.seconds ? Channels.duration(v.seconds) : 'No duration');
// The description as its owner wrote it, with links that can be opened.
const description = (text) => el('div', { class: 'description', dir: 'auto' }, text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((part, i) => (i % 2 ? el('a', { href: part, target: '_blank', rel: 'noreferrer' }, part) : part)));

function channelStatus(link) {
  const c = channelIn(link);
  if (!collectedVideos.data) return el('span', { class: 'meta' }, 'YouTube channel, see the Videos tab');
  if (!c) return el('span', { class: 'meta' }, 'Not collected yet. The update job reads the channels in ', el('a', { href: TOPICS_FILE, target: '_blank', rel: 'noreferrer' }, 'topics.json'), ': add this link to "websites" there.');
  if (c.error) return el('span', { class: 'error' }, `Could not be read: ${c.error}${c.checked ? `. Showing the videos of ${moment(c.checked)}` : ''}`);
  return el('span', { class: 'meta' }, `${count(c.videos.length, 'video')}, last collected ${moment(c.checked)}`);
}

function videosView(topic) {
  const links = channelsOf(topic);
  const box = el('div', {});
  const draw = () => {
    if (!collectedVideos.data) return box.replaceChildren(el('p', { class: 'empty', role: 'status' }, collectedVideos.error ? 'The videos could not be loaded. You may be offline.' : 'Loading the videos…'));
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
      !all.length && el('p', { class: 'empty' }, 'No videos collected yet. The state of each channel is below.'),
      list, el('div', { class: 'actions' }, more),
    ].filter(Boolean));
  };
  draw();
  if (Date.now() - collectedVideos.at >= STALE) loadVideos().then(() => { if (show === 'videos' && box.isConnected) render(); });
  return [box];
}

function videoScreen(topic, id) {
  const head = [back(`#/topic/${topic.id}`, topic.name)];
  show = 'videos';
  if (!collectedVideos.data) {
    if (!collectedVideos.error) loadVideos().then(() => { if (location.hash === `#/video/${topic.id}/${id}`) render(true); });
    return [...head, el('p', { class: 'empty', role: 'status' }, collectedVideos.error ? 'The videos could not be loaded. You may be offline.' : 'Loading the video…')];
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
