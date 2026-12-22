'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSignIn } from '../lib/auth.js';
import { COOKIE, MAX_AGE, createSession, passwordIsRight } from '../lib/session.js';
import { query } from '../lib/db.js';
import { deleteTopic, saveTopic, validId } from '../lib/topics.js';

export async function signIn(_state, form) {
  const [{ count }] = await query("SELECT count(*)::int FROM login_failures WHERE at > now() - interval '15 minutes'");
  if (count >= 10) return { error: 'Too many wrong passwords. Try again in 15 minutes.' };
  if (!passwordIsRight(form.get('password') ?? '')) {
    await query('INSERT INTO login_failures DEFAULT VALUES');
    return { error: 'That password is not right.' };
  }
  await query('DELETE FROM login_failures');
  (await cookies()).set(COOKIE, createSession(), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1', maxAge: MAX_AGE, path: '/' });
  redirect('/');
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
  redirect('/login');
}

export async function saveTopicAction(id, _state, form) {
  await requireSignIn();
  const values = Object.fromEntries(['name', 'sites', 'any', 'must', 'exclude', 'sort'].map((k) => [k, String(form.get(k) ?? '')]));
  let saved;
  try {
    saved = await saveTopic(id == null ? null : validId(id), values);
  } catch (err) {
    return { error: err.message, values };
  }
  redirect(`/topics/${saved}`);
}

export async function deleteTopicAction(id) {
  await requireSignIn();
  if (validId(id)) await deleteTopic(validId(id));
  redirect('/');
}
