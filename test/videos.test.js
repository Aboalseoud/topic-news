import test from 'node:test';
import assert from 'node:assert/strict';
import { channelLink, duration } from '../lib/channels.js';
import { readChannel, seconds } from '../local/videos.mjs';

const LINK = 'https://www.youtube.com/@evtalk';
const HOUR = 3600e3;
const id = (n) => `video${String(n).padStart(6, '0')}`;

// YouTube's service with videos 1 to n, newest (n) first, 50 on a page.
function service(t, n, { gone = [] } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const u = new URL(url);
    const p = u.searchParams;
    calls.push({ path: u.pathname.split('/').at(-1), url: String(url), init });
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (u.pathname.endsWith('/channels')) return reply({ items: p.get('forHandle') === '@evtalk' ? [{ id: 'UC1', snippet: { title: 'EV Talk' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] : [] });
    if (u.pathname.endsWith('/playlistItems')) {
      const from = Number(p.get('pageToken') || 0);
      const all = Array.from({ length: n }, (_, i) => n - i).filter((v) => !gone.includes(v));
      return reply({ items: all.slice(from, from + 50).map((v) => ({ contentDetails: { videoId: id(v) } })), ...(from + 50 < all.length && { nextPageToken: String(from + 50) }) });
    }
    return reply({ items: p.get('id').split(',').map((v) => ({ id: v, snippet: { title: `Title ${v}`, publishedAt: new Date(Number(v.slice(5)) * HOUR).toISOString(), description: 'Some\n text', liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT12M34S' }, status: { embeddable: true } })) });
  });
  return calls;
}

test('links of channels, but not of single videos', () => {
  assert.equal(channelLink('https://m.youtube.com/@EVTalk/videos?si=x'), LINK);
  assert.equal(channelLink('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), 'https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw');
  for (const url of ['https://www.youtube.com/watch?v=9hE5-98ZeCg', 'https://youtu.be/9hE5-98ZeCg', 'https://cnevpost.com/@evtalk', 'https://www.youtube.com/channel/x']) assert.equal(channelLink(url), null);
});

test('durations', () => {
  assert.deepEqual(['PT12M34S', 'PT1H2M3S', 'PT45S', 'P1DT1S', 'P0D'].map(seconds), [754, 3723, 45, 86401, 0]);
  assert.deepEqual([754, 3723, 45].map(duration), ['12:34', '1:02:03', '0:45']);
});

test('all videos the first time, then only the new ones, and deleted ones go once a day', async (t) => {
  const calls = service(t, 120);
  const first = await readChannel('secret', LINK, undefined, HOUR);
  assert.equal(first.videos.length, 120);
  assert.deepEqual([first.name, first.videos[0].id, first.videos[0].seconds, first.videos[0].about], ['EV Talk', id(120), 754, 'Some\n text']);
  assert.ok(calls.every((c) => !c.url.includes('secret') && c.init.headers['x-goog-api-key'] === 'secret'));

  t.mock.restoreAll();
  const later = service(t, 122, { gone: [5] });
  const second = await readChannel('secret', LINK, first, 5 * HOUR);
  assert.equal(second.videos.length, 122);
  assert.equal(second.videos[0].id, id(122));
  assert.equal(later.filter((c) => c.path === 'playlistItems').length, 2);

  const third = await readChannel('secret', LINK, second, 30 * HOUR);
  assert.equal(third.videos.length, 121);
  assert.ok(!third.videos.some((v) => v.id === id(5)));
  await assert.rejects(readChannel('secret', 'https://www.youtube.com/@nobody'), /no channel/);
});
