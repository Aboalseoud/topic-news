'use client';

import { useActionState } from 'react';
import { signIn } from '../app/actions.js';

export default function LoginForm() {
  const [state, action, pending] = useActionState(signIn, {});
  return (
    <form action={action} className="form">
      <label>Password<input type="password" name="password" autoComplete="current-password" required autoFocus /></label>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button className="button" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
