// Reads the YouTube channels in topics.json into videos.json: every public
// video with its title, duration and description, through YouTube's official
// data service. The key is the repository secret YOUTUBE_API_KEY.
import fs from 'node:fs';
import { channelLink } from '../lib/channels.js';

const HOUR = 3600e3;
const FULL = 20 * HOUR; // How often all videos of a channel are read again.
const KEEP = 30 * 24 * HOUR; // YouTube's rules: older data must be read again or deleted.

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The key goes in a header, so that it is never part of an address or a log.
async function youtube(key, path, params) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(30e3) });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Refused(res.status, String(answer.error?.message ?? `HTTP ${res.status}`).replace(/<[^>]*>/g, '').slice(0, 200));
  return answer;
}

export const seconds = (iso) => {
  const [, d, h, m, s] = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '') ?? [];
  return (Number(d ?? 0) * 24 + Number(h ?? 0)) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0);
};

export async function readChannel(key, link, before, now = Date.now()) {
  const [kind, name] = [link.split('/')[3], link.split('/').at(-1)];
  const which = kind === 'channel' ? { id: name } : kind === 'user' ? { forUsername: name } : { forHandle: name };
  const channel = (await youtube(key, 'channels', { part: 'snippet,contentDetails', ...which })).items?.[0];
  if (!channel) throw new Error('YouTube has no channel with this link');
  const known = new Map((before?.videos ?? []).map((v) => [v.id, v]));
  const full = !(now - before?.full < FULL);
  const ids = [];
  for (let pageToken = ''; pageToken != null;) {
    let page;
    try {
      page = await youtube(key, 'playlistItems', { part: 'contentDetails', playlistId: channel.contentDetails.relatedPlaylists.uploads, maxResults: 50, ...(pageToken && { pageToken }) });
    } catch (err) {
      if (err.status !== 404) throw err; // A channel without videos has no list.
      page = {};
    }
    const found = (page.items ?? []).map((i) => i.contentDetails.videoId);
    ids.push(...found);
    // Between the full readings, only as far back as there is something new.
    pageToken = !full && found.every((id) => known.has(id)) ? null : page.nextPageToken ?? null;
  }
  const read = new Map();
  const wanted = [...new Set(ids)];
  for (let i = 0; i < wanted.length; i += 50) {
    const { items = [] } = await youtube(key, 'videos', { part: 'snippet,contentDetails,status', id: wanted.slice(i, i + 50).join(','), maxResults: 50 });
    for (const { id, snippet, contentDetails, status } of items) {
      const live = snippet.liveBroadcastContent !== 'none' && snippet.liveBroadcastContent;
      read.set(id, {
        id, title: snippet.title, date: snippet.publishedAt, seconds: seconds(contentDetails.duration),
        ...(live && { live }), ...(status?.embeddable === false && { closed: true }),
        about: (snippet.description ?? '').replace(/\r/g, '').trim(),
      });
    }
  }
  // A full reading also drops the videos that were deleted or made private.
  const videos = full ? [...read.values()] : [...read.values(), ...[...known.values()].filter((v) => !read.has(v.id) && !wanted.includes(v.id))];
  return { id: channel.id, name: channel.snippet.title, checked: now, full: full ? now : before.full, videos: videos.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)) };
}

export async function readVideos(topics, file, { env = process.env } = {}) {
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { channels: {} };
  const links = [...new Set(topics.flatMap((t) => t.websites.map(channelLink)).filter(Boolean))];
  if (!links.length) return;
  const channels = {};
  for (const link of links) {
    const before = old.channels[link];
    try {
      if (!env.YOUTUBE_API_KEY) throw new Error('The secret YOUTUBE_API_KEY is not set');
      channels[link] = await readChannel(env.YOUTUBE_API_KEY, link, before);
      console.log(`Videos | ${link} | ${channels[link].videos.length} videos`);
    } catch (err) {
      const fresh = before && Date.now() - before.checked < KEEP;
      channels[link] = { videos: [], ...(fresh && before), error: err.message };
      console.log(`::warning::Videos | ${link} | ${err.message}`);
    }
  }
  fs.writeFileSync(file, JSON.stringify({ updated: Date.now(), channels }));
}
