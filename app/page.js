import Link from 'next/link';
import { requireSignIn } from '../lib/auth.js';
import { listTopics } from '../lib/topics.js';
import { formatTime } from '../lib/format.js';
import { signOut } from './actions.js';

export default async function Home() {
  await requireSignIn();
  const topics = await listTopics();
  return (
    <>
      <header className="top">
        <h1>Your topics</h1>
        <Link className="button" href="/topics/new">New topic</Link>
      </header>
      {topics.length === 0 && <p className="empty">No topics yet. Create one, then add its websites and keywords.</p>}
      <ul className="rows">
        {topics.map((t) => (
          <li key={t.id}>
            <Link className="row" href={`/topics/${t.id}`}>
              <strong dir="auto">{t.name}</strong>
              <span className="meta">
                {t.matches} {t.matches === 1 ? 'article' : 'articles'} from {t.sites} {t.sites === 1 ? 'website' : 'websites'}
                {t.checked_at ? `, checked ${formatTime(t.checked_at)}` : ', not checked yet'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <form action={signOut} className="foot"><button className="link">Sign out</button></form>
    </>
  );
}
