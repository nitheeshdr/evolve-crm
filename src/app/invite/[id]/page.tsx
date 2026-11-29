import Link from 'next/link';
import { headers } from 'next/headers';
import { getAuth } from '@/lib/auth';
import { getSession } from '@/lib/session';
import { AcceptInvite } from './AcceptInvite';

export const metadata = { title: 'Join workspace' };

export default async function InvitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const safeId = /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : '';
  const session = await getSession();
  const next = encodeURIComponent(`/invite/${safeId}`);
  let body: React.ReactNode;

  if (!safeId) body = <p className="text-sm text-critical">This invitation link is not valid.</p>;
  else if (!session) {
    body = (
      <>
        <p className="mb-5 text-sm text-ink-3">Sign in or create an account with the email address the invitation was sent to.</p>
        <div className="flex gap-2">
          <Link href={`/login?next=${next}`} className="inline-flex h-9 flex-1 items-center justify-center rounded-ctl bg-ink text-[13px] font-medium text-paper">Sign in</Link>
          <Link href={`/signup?next=${next}`} className="inline-flex h-9 flex-1 items-center justify-center rounded-ctl border border-line text-[13px] font-medium">Create account</Link>
        </div>
      </>
    );
  } else {
    try {
      const inv = await getAuth().api.getInvitation({ query: { id: safeId }, headers: await headers() });
      body = (
        <>
          <p className="mb-5 text-sm text-ink-3">You were invited to join <b className="text-ink">{inv.organizationName}</b> as <b className="text-ink">{inv.role}</b>.</p>
          <AcceptInvite id={safeId} organizationId={inv.organizationId} />
        </>
      );
    } catch {
      body = <p className="text-sm text-critical">This invitation is invalid, expired, or was sent to a different email address than {session.user.email}.</p>;
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4">
      <div className="w-full max-w-[420px] rounded-dlg border border-line bg-raised p-7 shadow-pop">
        <h1 className="mb-2 text-[22px] font-semibold tracking-tight">Join a workspace</h1>
        {body}
      </div>
    </main>
  );
}
