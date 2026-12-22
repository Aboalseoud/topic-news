import { listTopics } from '../../../lib/topics.js';
import { isStale, refreshTopic } from '../../../lib/refresh.js';
import { safeEqual } from '../../../lib/session.js';

export const maxDuration = 300;

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
    return Response.json({ error: 'Not allowed' }, { status: 401 });
  }
  const started = Date.now();
  const topics = (await listTopics()).filter(isStale).sort((a, b) => new Date(a.checked_at ?? 0) - new Date(b.checked_at ?? 0));
  let checked = 0;
  for (const topic of topics) {
    if (Date.now() - started > 100e3) break;
    if (await refreshTopic(topic.id)) checked++;
  }
  return Response.json({ checked, topics: topics.length });
}
