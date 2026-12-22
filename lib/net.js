import dns from 'node:dns';
import net from 'node:net';
import { Agent, EnvHttpProxyAgent, fetch as undiciFetch } from 'undici';

// Websites are typed in by hand and pages can redirect anywhere, so every
// connection is limited to public addresses.
const blocked = new net.BlockList();
for (const [addr, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(addr, bits, 'ipv4');
for (const [addr, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) {
  blocked.addSubnet(addr, bits, 'ipv6');
}

export function isPrivateAddress(ip) {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], 'ipv4');
  if (/^::ffff:/i.test(ip)) return true;
  return blocked.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');
}

const allowPrivate = () => process.env.NODE_ENV !== 'production' && process.env.ALLOW_PRIVATE_HOSTS === '1';

function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const safe = allowPrivate() ? addresses : addresses.filter((a) => !isPrivateAddress(a.address));
    if (!safe.length) return callback(new Error('This address is not a public website'));
    if (options.all) return callback(null, safe);
    callback(null, safe[0].address, safe[0].family);
  });
}

export function assertPublicUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https addresses are allowed');
  if (url.username || url.password) throw new Error('Addresses with a login inside are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!allowPrivate()) {
    if (net.isIP(host) ? isPrivateAddress(host) : !host.includes('.') || /\.(local|internal|localhost)$/i.test(host)) {
      throw new Error('This address is not a public website');
    }
  }
  return url;
}

let dispatcher;
function getDispatcher() {
  dispatcher ??= process.env.HTTPS_PROXY || process.env.https_proxy
    ? new EnvHttpProxyAgent()
    : new Agent({ connect: { lookup: publicLookup } });
  return dispatcher;
}

export const USER_AGENT = 'TopicNewsReader/1.0 (personal news reader)';
const MAX_BYTES = 6 * 1024 * 1024;

export class HttpError extends Error {
  constructor(status) {
    super(`The site answered with error ${status}`);
    this.status = status;
  }
}

function decode(buffer, contentType) {
  const head = buffer.subarray(0, 2048).toString('latin1');
  const charset = contentType?.match(/charset=["']?([\w-]+)/i)?.[1]
    ?? head.match(/<\?xml[^>]*encoding=["']([\w-]+)/i)?.[1]
    ?? head.match(/<meta[^>]*charset=["']?([\w-]+)/i)?.[1]
    ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

// checkUrl runs on the first address and on every redirect.
export async function getText(startUrl, { timeout = 15000, checkUrl } = {}) {
  const signal = AbortSignal.timeout(timeout);
  let url = assertPublicUrl(startUrl);
  for (let hop = 0; hop < 6; hop++) {
    await checkUrl?.(url.href);
    const res = await undiciFetch(url, {
      dispatcher: getDispatcher(),
      redirect: 'manual',
      signal,
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,application/json;q=0.9,*/*;q=0.5',
        'accept-language': 'en,ar;q=0.9',
      },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel();
      url = assertPublicUrl(new URL(res.headers.get('location'), url));
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new HttpError(res.status);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error('The page is too large');
      chunks.push(chunk);
    }
    const contentType = res.headers.get('content-type') ?? '';
    return { url: url.href, contentType, text: decode(Buffer.concat(chunks), contentType) };
  }
  throw new Error('Too many redirects');
}
