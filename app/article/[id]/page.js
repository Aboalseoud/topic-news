import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSignIn } from '../../../lib/auth.js';
import { getArticle } from '../../../lib/topics.js';
import { formatDay, host, uniqueTerms } from '../../../lib/format.js';

function Block({ block }) {
  if (block.type === 'img') return <img src={block.src} alt={block.text} loading="lazy" referrerPolicy="no-referrer" />;
  if (block.type === 'h') return <h2 dir="auto">{block.text}</h2>;
  if (block.type === 'quote') return <blockquote dir="auto">{block.text}</blockquote>;
  const classes = { li: 'bullet', caption: 'caption', row: 'tablerow' };
  return <p dir="auto" className={classes[block.type]}>{block.text}</p>;
}

export default async function Article({ params }) {
  await requireSignIn();
  const article = await getArticle((await params).id);
  if (!article) notFound();
  const blocks = article.blocks ?? [];
  const same = (a, b) => a?.trim().toLowerCase() === b?.trim().toLowerCase();
  const body = same(blocks[0]?.text, article.title) ? blocks.slice(1) : blocks;
  return (
    <article>
      <Link className="back" href={`/topics/${article.topic_id}`}>{article.topic_name}</Link>
      <h1 dir="auto">{article.title || article.url}</h1>
      <p className="meta">
        {formatDay(article.published_at)} · {host(article.url)}
        {article.matched?.length > 0 && <> · matches {uniqueTerms(article.matched).join(', ')}</>}
      </p>
      <p><a className="button" href={article.url} target="_blank" rel="noreferrer">Open the original</a></p>
      <div className="body">
        {article.text
          ? body.map((b, i) => <Block key={i} block={b} />)
          : <>
              {article.excerpt && <p dir="auto">{article.excerpt}</p>}
              <p className="empty">The full text isn&apos;t available here{article.read_error ? `: ${article.read_error.toLowerCase()}` : ''}. Open the original to read it.</p>
            </>}
      </div>
    </article>
  );
}
