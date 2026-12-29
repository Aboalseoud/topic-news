// Links of YouTube channels, used by the page and by the update job.

export const isYouTube = (url) => /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)$/.test(new URL(url).hostname);

// One way to write the link of a channel, or null when it is not a channel,
// such as the link of one video. "/videos" and "?si=…" at the end don't count.
export function channelLink(url) {
  if (!isYouTube(url)) return null;
  let path;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const [, kind, name] = path.match(/^\/(@|channel\/|user\/|c\/)([^/\s]+)/) ?? [];
  if (!name || (kind === 'channel/' && !/^UC[\w-]{22}$/.test(name))) return null;
  return `https://www.youtube.com/${kind}${kind === 'channel/' ? name : name.toLowerCase()}`;
}

// 754 → "12:34", 3723 → "1:02:03"
export function duration(seconds) {
  const two = (n) => String(n).padStart(2, '0');
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
