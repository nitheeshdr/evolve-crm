'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Calendar, Check, Mail, Phone, StickyNote, Users } from 'lucide-react';
import { saveRecord, toggleActivityAction } from '@/app/(app)/actions';
import { Button, cx } from '@/components/ui';
import { dateTime, relative } from './format';

export type Activity = {
  id: string; type: string; subject: string; body: string | null; due_at: string | Date | null; done_at: string | Date | null;
  priority: string; owner_id: string | null; contact: string | null; deal: string | null; company: string | null;
  contact_id: string | null; deal_id: string | null; company_id: string | null; created_at: string | Date;
};

const ICON = { task: Check, call: Phone, meeting: Users, note: StickyNote, email: Mail } as Record<string, typeof Check>;
const PRIORITY_COLOR: Record<string, string> = { urgent: 'var(--urgent)', high: 'var(--high)', medium: 'var(--medium)', low: 'var(--low)' };

export function ActivityCheck({ id, done }: { id: string; done: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button disabled={busy} aria-label={done ? 'Mark as not done' : 'Mark as done'} aria-pressed={done}
      onClick={async () => {
        setBusy(true);
        const r = await toggleActivityAction({ id });
        setBusy(false);
        if (!r.ok) toast.error(r.error); else router.refresh();
      }}
      className={cx('flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
        done ? 'border-success bg-success text-white' : 'border-line-3 hover:border-ink')}>
      {done && <Check className="size-3" strokeWidth={3} />}
    </button>
  );
}

export function ActivityRow({ a, members }: { a: Activity; members: Record<string, string> }) {
  const Icon = ICON[a.type] ?? Check;
  const done = Boolean(a.done_at);
  const overdue = !done && a.due_at && new Date(String(a.due_at)).getTime() < Date.now();
  const link = a.deal_id ? `/deals/${a.deal_id}` : a.contact_id ? `/contacts/${a.contact_id}` : a.company_id ? `/companies/${a.company_id}` : null;
  return (
    <li className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
      {a.type === 'note' ? <StickyNote className="mt-0.5 size-[18px] text-ink-4" /> : <ActivityCheck id={a.id} done={done} />}
      <div className="min-w-0 flex-1">
        <p className={cx('text-sm', done && 'text-ink-4 line-through')}>
          {a.type !== 'note' && <Icon className="mr-1.5 inline size-3.5 text-ink-4" />}{a.subject}
          <span className="ml-2 inline-block size-1.5 rounded-full align-middle" style={{ background: PRIORITY_COLOR[a.priority] }} title={`${a.priority} priority`} />
        </p>
        {a.body && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-3">{a.body}</p>}
        <p className="mt-1 text-xs text-ink-4">
          {link && <Link href={link} className="hover:underline">{a.deal ?? a.contact ?? a.company}</Link>}
          {link && ' · '}
          {a.owner_id ? members[a.owner_id] ?? '' : 'Unassigned'}
        </p>
      </div>
      {a.due_at && (
        <span suppressHydrationWarning className={cx('shrink-0 text-xs', overdue ? 'text-[var(--overdue)]' : 'text-ink-4')} title={dateTime(a.due_at)}>
          {done ? `done ${relative(a.done_at)}` : relative(a.due_at)}
        </span>
      )}
    </li>
  );
}

/** Quick add for a record page: note, call, task or meeting linked to the record. */
export function QuickActivity({ link }: { link: Partial<Record<'contact_id' | 'company_id' | 'deal_id', string>> }) {
  const [type, setType] = useState('note');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    const due = fd.get('due_at');
    const res = await saveRecord('activities', null, {
      type, subject: fd.get('subject'), body: fd.get('body'), priority: 'medium',
      due_at: due ? new Date(String(due)).toISOString() : '', ...link,
    });
    setBusy(false);
    if (!res.ok) { toast.error(res.error); return; }
    form.reset();
    toast(type === 'note' ? 'Note added' : 'Activity scheduled');
    router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="rounded-card border border-line bg-raised p-3">
      <div className="mb-2 flex gap-1">
        {['note', 'task', 'call', 'meeting', 'email'].map((t) => (
          <button type="button" key={t} onClick={() => setType(t)}
            className={cx('h-[26px] rounded-full px-2.5 text-[12.5px] capitalize', type === t ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-hover')}>{t}</button>
        ))}
      </div>
      <input name="subject" required maxLength={300} placeholder={type === 'note' ? 'Note title' : `${type[0].toUpperCase()}${type.slice(1)} subject`}
        className="mb-2 h-9 w-full rounded-ctl border border-line bg-raised px-3 text-sm focus:border-line-3 focus:outline-none" />
      <textarea name="body" rows={2} maxLength={8000} placeholder="Details (optional)"
        className="mb-2 w-full rounded-ctl border border-line bg-raised px-3 py-2 text-sm focus:border-line-3 focus:outline-none" />
      <div className="flex items-center justify-between gap-2">
        {type !== 'note' ? (
          <label className="flex items-center gap-2 text-xs text-ink-3"><Calendar className="size-3.5" />
            <input type="datetime-local" name="due_at" className="h-8 rounded-ctl border border-line bg-raised px-2 text-xs" />
          </label>
        ) : <span />}
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : type === 'note' ? 'Add note' : 'Schedule'}</Button>
      </div>
    </form>
  );
}
