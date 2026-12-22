import Link from 'next/link';

export default function NotFound() {
  return <><h1>Not found</h1><p>This page doesn&apos;t exist or was deleted.</p><Link className="button" href="/">Go to your topics</Link></>;
}
