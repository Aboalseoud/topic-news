import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE, sessionIsValid } from './session.js';

export async function isSignedIn() {
  return sessionIsValid((await cookies()).get(COOKIE)?.value);
}

export async function requireSignIn() {
  if (!(await isSignedIn())) redirect('/login');
}
