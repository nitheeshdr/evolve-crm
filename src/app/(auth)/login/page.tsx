import { env } from '@/env';
import { AuthForm } from '../AuthForm';

export const metadata = { title: 'Sign in' };

/** Only same-site relative paths are allowed as redirect targets (no open redirects). */
function safeNext(v: unknown) {
  return typeof v === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(v) && !v.startsWith('//') ? v : undefined;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const e = env();
  const next = safeNext((await searchParams).next);
  return <AuthForm mode="login" next={next} github={Boolean(e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET)} />;
}
