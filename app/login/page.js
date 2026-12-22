import { redirect } from 'next/navigation';
import { isSignedIn } from '../../lib/auth.js';
import LoginForm from '../../components/LoginForm.js';

export default async function Login() {
  if (await isSignedIn()) redirect('/');
  return (
    <>
      <header className="top"><h1>Topic News</h1></header>
      <LoginForm />
    </>
  );
}
