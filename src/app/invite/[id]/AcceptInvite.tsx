'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import { Button } from '@/components/ui';

export function AcceptInvite({ id, organizationId }: { id: string; organizationId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  async function accept() {
    setBusy(true);
    const r = await authClient.organization.acceptInvitation({ invitationId: id });
    if (r.error) { setBusy(false); setError(r.error.message ?? 'Could not accept invitation'); return; }
    await authClient.organization.setActive({ organizationId });
    router.replace('/dashboard');
    router.refresh();
  }
  return (
    <>
      {error && <p role="alert" className="mb-3 rounded-ctl bg-critical-wash px-3 py-2 text-sm text-critical">{error}</p>}
      <div className="flex gap-2">
        <Button className="h-9 flex-1" disabled={busy} onClick={accept}>{busy ? 'Joining…' : 'Accept invitation'}</Button>
        <Button variant="outline" className="h-9" onClick={async () => { await authClient.organization.rejectInvitation({ invitationId: id }); router.replace('/'); }}>Decline</Button>
      </div>
    </>
  );
}
