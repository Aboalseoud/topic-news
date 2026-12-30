// Reads the YouTube channels in channels.json and topics.json into videos.json: every public
// video with its title, duration and description, through YouTube's official
// data service. The key is the repository secret YOUTUBE_API_KEY.
import fs from 'node:fs';
import { channelLink } from '../lib/channels.js';
import { KEEP, readChannel } from '../lib/youtube.js';

export async function readVideos(urls, file, { env = process.env } = {}) {
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { channels: {} };
  const links = [...new Set(urls.map(channelLink).filter(Boolean))];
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
