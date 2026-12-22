import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSignIn } from '../../../../lib/auth.js';
import { getTopic } from '../../../../lib/topics.js';
import { deleteTopicAction } from '../../../actions.js';
import TopicForm from '../../../../components/TopicForm.js';

export default async function EditTopic({ params }) {
  await requireSignIn();
  const topic = await getTopic((await params).id);
  if (!topic) notFound();
  const lines = (values) => values.join('\n');
  return (
    <>
      <Link className="back" href={`/topics/${topic.id}`}>{topic.name}</Link>
      <header className="top"><h1>Edit topic</h1></header>
      <TopicForm id={topic.id} initial={{ name: topic.name, sites: lines(topic.sites.map((s) => s.url)), must: lines(topic.must_terms), any: lines(topic.any_terms), exclude: lines(topic.exclude_terms), sort: topic.sort }} />
      <details className="danger">
        <summary>Delete this topic</summary>
        <p>This removes the topic, its settings and its saved articles. It can&apos;t be undone.</p>
        <form action={deleteTopicAction.bind(null, topic.id)}><button className="button red">Delete {topic.name}</button></form>
      </details>
    </>
  );
}
