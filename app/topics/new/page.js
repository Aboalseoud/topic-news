import Link from 'next/link';
import { requireSignIn } from '../../../lib/auth.js';
import TopicForm from '../../../components/TopicForm.js';

export default async function NewTopic() {
  await requireSignIn();
  return (
    <>
      <Link className="back" href="/">Topics</Link>
      <header className="top"><h1>New topic</h1></header>
      <TopicForm initial={{ name: '', sites: '', must: '', any: '', exclude: '', sort: 'newest' }} />
    </>
  );
}
