import { env } from '@/env';
import { AuthForm } from '../AuthForm';

export const metadata = { title: 'Create account' };

/** Only same-site relative paths are allowed as redirect targets (no open redirects). */
function safeNext(v: unknown) {
  return typeof v === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(v) && !v.startsWith('//') ? v : undefined;
}

export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const e = env();
  const next = safeNext((await searchParams).next);
  return <AuthForm mode="signup" next={next} github={Boolean(e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET)} />;
}
