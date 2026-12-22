import crypto from 'node:crypto';

const DAYS = 60;
export const COOKIE = 'topic_news_session';
export const MAX_AGE = DAYS * 86400;

function password() {
  const value = process.env.APP_PASSWORD ?? '';
  if (value.length < 8) throw new Error('APP_PASSWORD must be set to at least 8 characters');
  return value;
}

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
export const safeEqual = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

// The cookie is signed with the password, so changing the password signs every device out.
const sign = (expires) => crypto.createHmac('sha256', crypto.scryptSync(password(), 'topic-news-session', 32)).update(String(expires)).digest('hex');

export const passwordIsRight = (attempt) => safeEqual(attempt, password());

export function createSession(now = Date.now()) {
  const expires = now + MAX_AGE * 1000;
  return `${expires}.${sign(expires)}`;
}

export function sessionIsValid(token, now = Date.now()) {
  const m = String(token ?? '').match(/^(\d{10,16})\.([0-9a-f]{64})$/);
  return Boolean(m && Number(m[1]) > now && safeEqual(m[2], sign(m[1])));
}
