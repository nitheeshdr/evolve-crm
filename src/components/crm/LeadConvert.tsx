'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRightLeft } from 'lucide-react';
import { convertLeadAction } from '@/app/(app)/actions';
import { Button, Field, Input } from '@/components/ui';
import { Sheet } from './Sheet';

export function LeadConvertButton({ id, name, company }: { id: string; name: string; company: string | null }) {
  const [open, setOpen] = useState(false);
  const [createDeal, setCreateDeal] = useState(true);
  const [value, setValue] = useState('0');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function convert() {
    setBusy(true);
    const res = await convertLeadAction({ id, createDeal, dealValue: Number(value || 0) });
    setBusy(false);
    if (!res.ok) { toast.error(res.error); return; }
    setOpen(false);
    toast('Lead converted');
    const d = res.data as { contactId: string; dealId: string | null };
    router.push(d.dealId ? `/deals/${d.dealId}` : `/contacts/${d.contactId}`);
  }

  return (
    <>
      <Button variant="ghost" className="h-7 px-2" onClick={() => setOpen(true)}><ArrowRightLeft className="size-3.5" />Convert</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Convert lead">
        <p className="mb-4 text-sm text-ink-2">
          Creates a contact for <b>{name}</b>{company ? <> and the company <b>{company}</b> (or links an existing one)</> : null}.
        </p>
        <label className="mb-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={createDeal} onChange={(e) => setCreateDeal(e.target.checked)} className="size-4" />
          Also create a deal
        </label>
        {createDeal && (
          <Field label="Deal value">
            <Input type="number" min={0} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        <div className="mt-6 flex justify-end"><Button disabled={busy} onClick={convert}>{busy ? 'Converting…' : 'Convert lead'}</Button></div>
      </Sheet>
    </>
  );
}
