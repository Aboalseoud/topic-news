'use client';

import { useActionState } from 'react';
import { saveTopicAction } from '../app/actions.js';

export default function TopicForm({ id = null, initial }) {
  const [state, action, pending] = useActionState(saveTopicAction.bind(null, id), {});
  const v = state.values ?? initial;
  return (
    <form action={action} className="form" key={JSON.stringify(state.values ?? null)}>
      <label>Topic name<input name="name" defaultValue={v.name} dir="auto" maxLength={80} required /></label>
      <label>Websites<span className="hint">One address per line</span>
        <textarea name="sites" rows={4} defaultValue={v.sites} inputMode="url" autoCapitalize="none" spellCheck={false} required />
      </label>
      <label>Must include all of these<span className="hint">Every article shown has each of these keywords. One per line.</span>
        <textarea name="must" rows={2} defaultValue={v.must} dir="auto" />
      </label>
      <label>Include at least one of these<span className="hint">One of them is enough. Good for other names of the same thing.</span>
        <textarea name="any" rows={4} defaultValue={v.any} dir="auto" />
      </label>
      <label>Exclude<span className="hint">Articles with any of these are hidden</span>
        <textarea name="exclude" rows={2} defaultValue={v.exclude} dir="auto" />
      </label>
      <p className="hint">Put a keyword in &quot;quotes&quot; to match capital letters exactly. Leave all keywords empty to see every article.</p>
      <label>Order
        <select name="sort" defaultValue={v.sort}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </label>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button className="button" disabled={pending}>{pending ? 'Saving…' : 'Save topic'}</button>
    </form>
  );
}
