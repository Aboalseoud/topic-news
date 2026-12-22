import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSignIn } from '../../../lib/auth.js';
import { countArticles, getTopic, listArticles } from '../../../lib/topics.js';
import { isStale } from '../../../lib/refresh.js';
import { formatDay, formatTime, host, uniqueTerms } from '../../../lib/format.js';
import Refresh from '../../../components/Refresh.js';

const METHODS = { feed: 'news feed', sitemap: 'site map', links: 'links on the page' };

export default async function Topic({ params, searchParams }) {
  await requireSignIn();
  const topic = await getTopic((await params).id);
  if (!topic) notFound();
  const headlineOnly = (await searchParams).show === 'headline';
  const [articles, counts] = await Promise.all([listArticles(topic, { headlineOnly }), countArticles(topic)]);
  const hasKeywords = topic.must_terms.length + topic.any_terms.length > 0;
  const rules = [
    topic.must_terms.length && `must include ${uniqueTerms(topic.must_terms).join(' and ')}`,
    topic.any_terms.length && `${topic.must_terms.length ? 'and ' : 'has '}${uniqueTerms(topic.any_terms).join(' or ')}`,
    topic.exclude_terms.length && `without ${uniqueTerms(topic.exclude_terms).join(' or ')}`,
  ].filter(Boolean).join(', ');
  return (
    <>
      <Link className="back" href="/">Topics</Link>
      <header className="top">
        <h1 dir="auto">{topic.name}</h1>
        <Link className="button quiet" href={`/topics/${topic.id}/edit`}>Edit</Link>
      </header>
      <p className="meta" dir="auto">{rules ? `Filter: ${rules}` : 'No keywords, so every article is shown'}. {topic.sort === 'oldest' ? 'Oldest' : 'Newest'} first.</p>
      <Refresh topicId={topic.id} stale={isStale(topic)} checked={topic.checked_at && formatTime(topic.checked_at)} />
      {hasKeywords && counts.all > 0 && (
        <nav className="tabs" aria-label="Where the keywords appear">
          <Link href={`/topics/${topic.id}`} aria-current={headlineOnly ? undefined : 'page'}>All mentions ({counts.all})</Link>
          <Link href={`/topics/${topic.id}?show=headline`} aria-current={headlineOnly ? 'page' : undefined}>In the headline ({counts.headline})</Link>
        </nav>
      )}
      {articles.length === 0 && topic.checked_at && <p className="empty">No articles match yet. New ones appear here when the websites publish them, or you can loosen the keywords with Edit.</p>}
      <ul className="rows">
        {articles.map((a) => (
          <li key={a.id}>
            <Link className="row" href={`/article/${a.id}`} prefetch={false}>
              <span className="meta">{formatDay(a.published_at)} · {host(a.url)}{a.readable ? '' : ' · headline only'}</span>
              <strong dir="auto">{a.title || a.url}</strong>
              {a.excerpt && <span className="excerpt" dir="auto">{a.excerpt}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <section className="sites">
        <h2>Websites</h2>
        <ul>
          {topic.sites.map((s) => (
            <li key={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer">{host(s.url)}</a>{' '}
              <span className={s.error ? 'error' : 'meta'}>{s.error ?? (s.method ? `Read through its ${METHODS[s.method]}` : 'Not checked yet')}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
