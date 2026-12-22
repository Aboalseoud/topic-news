'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function Refresh({ topicId, stale, checked }) {
  const router = useRouter();
  const [state, setState] = useState(stale ? 'checking' : 'idle');
  const started = useRef(false);

  const run = useCallback(async () => {
    setState('checking');
    try {
      const res = await fetch(`/api/topics/${topicId}/refresh`, { method: 'POST' });
      if (res.status === 401) return router.replace('/login');
      if (!res.ok) throw new Error();
      const { checked: finished } = await res.json();
      setState(finished ? 'idle' : 'busy');
      router.refresh();
    } catch {
      setState('failed');
    }
  }, [topicId, router]);

  useEffect(() => {
    if (!stale || started.current) return;
    started.current = true;
    run();
  }, [stale, run]);

  return (
    <div className="refresh">
      <span role="status">
        {state === 'checking' && 'Checking the websites. The first check can take a few minutes.'}
        {state === 'busy' && 'A check is already running. Try again in a minute.'}
        {state === 'failed' && 'The check did not finish. Try again.'}
        {state === 'idle' && (checked ? `Checked ${checked}` : 'Not checked yet')}
      </span>
      <button className="link" onClick={run} disabled={state === 'checking'}>Check now</button>
    </div>
  );
}
