import { isSignedIn } from '../../../../../lib/auth.js';
import { refreshTopic } from '../../../../../lib/refresh.js';
import { getTopic } from '../../../../../lib/topics.js';

export const maxDuration = 300;

export async function POST(_request, { params }) {
  if (!(await isSignedIn())) return Response.json({ error: 'Sign in first' }, { status: 401 });
  const topic = await getTopic((await params).id);
  if (!topic) return Response.json({ error: 'Topic not found' }, { status: 404 });
  return Response.json({ checked: await refreshTopic(topic.id) });
}
