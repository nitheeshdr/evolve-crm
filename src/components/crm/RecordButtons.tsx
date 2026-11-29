'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { ENTITIES, type EntityKey } from '@/lib/crm/entities';
import { removeRecord } from '@/app/(app)/actions';
import { Button } from '@/components/ui';
import { Sheet } from './Sheet';
import { RecordForm, type FormContext } from './RecordForm';

export function NewRecordButton({ entity, ctx, defaults, label, goToDetail = true }: {
  entity: EntityKey; ctx: FormContext; defaults?: Record<string, string>; label?: string; goToDetail?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const def = ENTITIES[entity];
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus className="size-3.5" />{label ?? `New ${def.singular.toLowerCase()}`}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`New ${def.singular.toLowerCase()}`}>
        <RecordForm entity={entity} ctx={ctx} defaults={defaults} onDone={(id) => {
          setOpen(false);
          if (goToDetail && def.hasDetailPage) router.push(`/${entity}/${id}`);
        }} />
      </Sheet>
    </>
  );
}

export function EditRecordButton({ entity, record, ctx, compact }: { entity: EntityKey; record: Record<string, unknown>; ctx: FormContext; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const def = ENTITIES[entity];
  return (
    <>
      <Button variant={compact ? 'ghost' : 'outline'} onClick={() => setOpen(true)} aria-label={`Edit ${def.singular}`} className={compact ? 'h-7 px-2' : ''}>
        <Pencil className="size-3.5" />{!compact && 'Edit'}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Edit ${def.singular.toLowerCase()}`}>
        <RecordForm entity={entity} record={record} ctx={ctx} onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

export function DeleteRecordButton({ entity, id, redirectTo, compact }: { entity: EntityKey; id: string; redirectTo?: string; compact?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const def = ENTITIES[entity];
  async function del() {
    setBusy(true);
    const res = await removeRecord(entity, id);
    setBusy(false);
    if (!res.ok) { toast.error(res.error); setConfirming(false); return; }
    toast(`${def.singular} deleted`);
    if (redirectTo) router.push(redirectTo);
    router.refresh();
  }
  if (confirming) {
    return (
      <span className="inline-flex items-center gap-1">
        <Button variant="danger" disabled={busy} onClick={del} className={compact ? 'h-7 px-2' : ''}>{busy ? 'Deleting…' : 'Confirm delete'}</Button>
        <Button variant="ghost" onClick={() => setConfirming(false)} className={compact ? 'h-7 px-2' : ''}>Cancel</Button>
      </span>
    );
  }
  return (
    <Button variant={compact ? 'ghost' : 'outline'} onClick={() => setConfirming(true)} aria-label={`Delete ${def.singular}`} className={compact ? 'h-7 px-2 text-ink-3' : 'text-critical'}>
      <Trash2 className="size-3.5" />{!compact && 'Delete'}
    </Button>
  );
}
