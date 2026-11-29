'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { authClient } from '@/lib/auth-client';
import { Button, Field, Input } from '@/components/ui';

export function AuthForm({ mode, github, next }: { mode: 'login' | 'signup'; github: boolean; next?: string }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    const password = String(f.get('password') ?? '');
    const res = mode === 'signup'
      ? await authClient.signUp.email({ name: String(f.get('name') ?? '').trim(), email, password })
      : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (res.error) {
      // Generic message on login so we don't reveal which accounts exist.
      setError(mode === 'login' ? 'Incorrect email or password.' : (res.error.message ?? 'Could not create account.'));
      return;
    }
    router.replace(next ?? (mode === 'signup' ? '/onboarding' : '/dashboard'));
    router.refresh();
  }

  return (
    <>
      <h1 className="text-[22px] font-semibold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
      <p className="mt-1 mb-6 text-sm text-ink-3">
        {mode === 'login' ? 'Sign in to your workspace.' : 'Start a workspace that evolves with you.'}
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        {mode === 'signup' && (
          <Field label="Name"><Input name="name" required maxLength={100} autoComplete="name" /></Field>
        )}
        <Field label="Email"><Input name="email" type="email" required maxLength={254} autoComplete="email" /></Field>
        <Field label="Password" hint={mode === 'signup' ? 'At least 12 characters. Breached passwords are rejected.' : undefined}>
          <Input name="password" type="password" required minLength={mode === 'signup' ? 12 : 1} maxLength={128}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        </Field>
        {error && <p role="alert" className="rounded-ctl bg-critical-wash px-3 py-2 text-sm text-critical">{error}</p>}
        <Button type="submit" disabled={busy} className="h-9 w-full">
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </Button>
      </form>
      {github && (
        <Button variant="outline" className="mt-3 h-9 w-full"
          onClick={() => authClient.signIn.social({ provider: 'github', callbackURL: '/dashboard' })}>
          Continue with GitHub
        </Button>
      )}
      <p className="mt-6 text-center text-sm text-ink-3">
        {mode === 'login' ? <>New here? <Link className="text-ink underline-offset-4 hover:underline" href={next ? `/signup?next=${encodeURIComponent(next)}` : '/signup'}>Create an account</Link></>
          : <>Already have an account? <Link className="text-ink underline-offset-4 hover:underline" href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}>Sign in</Link></>}
      </p>
    </>
  );
}
