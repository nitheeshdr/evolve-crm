'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Copy, Plus, Upload, X } from 'lucide-react';
import { Badge, Button, Card, Field, Input } from '@/components/ui';
import { cancelInviteAction, changeRoleAction, importAction, inviteAction, removeMemberAction, saveGeneralAction, saveStagesAction } from './actions';

const cls = 'h-9 w-full rounded-ctl border border-line bg-raised px-3 text-sm focus:border-line-3 focus:outline-none disabled:opacity-60';

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    async run<T>(p: Promise<{ ok: true; data?: T } | { ok: false; error: string }>, okMsg?: string) {
      setBusy(true);
      const r = await p;
      setBusy(false);
      if (!r.ok) { toast.error(r.error); return null; }
      if (okMsg) toast(okMsg);
      router.refresh();
      return r.data ?? true;
    },
  };
}

// ---------- General ----------
export function GeneralForm({ currency, sla, currencies, admin }: { currency: string; sla: Record<string, number>; currencies: readonly string[]; admin: boolean }) {
  const a = useAction();
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">Workspace defaults</h2>
      <p className="mb-4 text-sm text-ink-3">{admin ? 'Currency for amounts and SLA targets for new tickets.' : 'Only admins can change these.'}</p>
      <form action={async (fd) => { await a.run(saveGeneralAction(Object.fromEntries(fd)), 'Settings saved'); }} className="grid gap-4 sm:grid-cols-5">
        <Field label="Currency">
          <select name="currency" defaultValue={currency} className={cls} disabled={!admin}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
        {(['urgent', 'high', 'medium', 'low'] as const).map((p) => (
          <Field key={p} label={`SLA ${p} (hours)`}><Input name={`sla_${p}`} type="number" min={1} max={8760} defaultValue={sla[p]} disabled={!admin} /></Field>
        ))}
        {admin && <div className="sm:col-span-5"><Button type="submit" disabled={a.busy}>Save</Button></div>}
      </form>
    </Card>
  );
}

// ---------- Team ----------
type M = { memberId: string; id: string; name: string; email: string; role: string };
type Inv = { id: string; email: string; role: string; status: string; expiresAt: string | Date };

export function TeamPanel({ members, invitations, me, admin }: { members: M[]; invitations: Inv[]; me: string; admin: boolean }) {
  const a = useAction();
  const [link, setLink] = useState('');
  return (
    <div className="space-y-4">
      {admin && (
        <Card>
          <h2 className="text-[15px] font-semibold">Invite a teammate</h2>
          <p className="mb-4 text-sm text-ink-3">They must sign in with this email address to accept. Share the link with them.</p>
          <form className="flex flex-wrap gap-2" action={async (fd) => {
            const r = await a.run(inviteAction({ email: fd.get('email'), role: fd.get('role') }), 'Invitation created');
            if (r && typeof r === 'object' && 'url' in r) setLink(String(r.url));
          }}>
            <Input name="email" type="email" required placeholder="name@company.com" className="max-w-xs" aria-label="Email" />
            <select name="role" className={`${cls} w-36`} aria-label="Role"><option value="member">Member</option><option value="admin">Admin</option></select>
            <Button type="submit" disabled={a.busy}><Plus className="size-3.5" />Invite</Button>
          </form>
          {link && (
            <div className="mt-3 flex items-center gap-2 rounded-ctl bg-side p-2 text-sm">
              <code className="min-w-0 flex-1 truncate" data-testid="invite-link">{link}</code>
              <Button variant="chip" onClick={() => { navigator.clipboard.writeText(link); toast('Link copied'); }}><Copy className="size-3.5" />Copy</Button>
            </div>
          )}
        </Card>
      )}
      <Card className="p-0">
        <h2 className="px-5 pt-4 pb-2 text-[15px] font-semibold">Members <span className="font-normal text-ink-4">{members.length}</span></h2>
        <ul className="divide-y divide-line">
          {members.map((m) => (
            <li key={m.memberId} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="flex size-8 items-center justify-center rounded-full bg-hover text-xs font-semibold">{m.name.slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{m.name}{m.id === me && <span className="text-ink-4"> (you)</span>}</p><p className="truncate text-xs text-ink-4">{m.email}</p></div>
              {admin && m.role !== 'owner' && m.id !== me ? (
                <>
                  <select aria-label={`Role of ${m.name}`} defaultValue={m.role} className={`${cls} h-8 w-28`}
                    onChange={(e) => a.run(changeRoleAction({ memberId: m.memberId, role: e.target.value }), 'Role updated')}>
                    <option value="member">Member</option><option value="admin">Admin</option>
                  </select>
                  <Button variant="ghost" className="h-8 text-critical" onClick={() => a.run(removeMemberAction(m.memberId), 'Member removed')}>Remove</Button>
                </>
              ) : <Badge>{m.role}</Badge>}
            </li>
          ))}
        </ul>
      </Card>
      {invitations.length > 0 && (
        <Card className="p-0">
          <h2 className="px-5 pt-4 pb-2 text-[15px] font-semibold">Pending invitations</h2>
          <ul className="divide-y divide-line">
            {invitations.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <span className="flex-1 truncate">{i.email}</span><Badge>{i.role}</Badge>
                {admin && <Button variant="ghost" className="h-8" onClick={() => a.run(cancelInviteAction(i.id), 'Invitation cancelled')}><X className="size-3.5" />Cancel</Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

// ---------- Pipeline ----------
type Stage = { id: string | null; name: string; probability: number; kind: 'open' | 'won' | 'lost'; deals?: number };

export function PipelineEditor({ stages: initial, admin }: { stages: Stage[]; admin: boolean }) {
  const [stages, setStages] = useState<Stage[]>(initial);
  const a = useAction();
  const set = (i: number, p: Partial<Stage>) => setStages((s) => s.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const move = (i: number, d: number) => setStages((s) => { const n = [...s]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; });
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">Deal stages</h2>
      <p className="mb-4 text-sm text-ink-3">Probability drives the weighted forecast. Stages with deals cannot be removed.</p>
      <ul className="space-y-2">
        {stages.map((s, i) => (
          <li key={s.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2">
            <Input aria-label={`Stage ${i + 1} name`} value={s.name} onChange={(e) => set(i, { name: e.target.value })} maxLength={60} className="w-48" disabled={!admin} />
            <Input aria-label={`Stage ${i + 1} probability`} type="number" min={0} max={100} value={s.probability} onChange={(e) => set(i, { probability: Number(e.target.value) })} className="w-20" disabled={!admin} />
            <span className="text-xs text-ink-4">%</span>
            <select aria-label={`Stage ${i + 1} kind`} value={s.kind} onChange={(e) => set(i, { kind: e.target.value as Stage['kind'] })} className={`${cls} w-28`} disabled={!admin}>
              <option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option>
            </select>
            <span className="w-16 text-xs text-ink-4">{s.deals ?? 0} deals</span>
            {admin && <>
              <Button variant="ghost" className="h-8 px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="size-3.5" /></Button>
              <Button variant="ghost" className="h-8 px-2" disabled={i === stages.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="size-3.5" /></Button>
              <Button variant="ghost" className="h-8 px-2" disabled={(s.deals ?? 0) > 0} onClick={() => setStages(stages.filter((_, k) => k !== i))} aria-label="Remove stage"><X className="size-3.5" /></Button>
            </>}
          </li>
        ))}
      </ul>
      {admin && (
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={() => setStages([...stages, { id: null, name: 'New stage', probability: 50, kind: 'open' }])}><Plus className="size-3.5" />Add stage</Button>
          <Button disabled={a.busy} onClick={() => a.run(saveStagesAction({ stages: stages.map(({ id, name, probability, kind }) => ({ id, name, probability, kind })) }), 'Pipeline saved')}>Save pipeline</Button>
        </div>
      )}
    </Card>
  );
}

// ---------- Import ----------
/** RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export function ImportForm({ maxRows }: { maxRows: number }) {
  const a = useAction();
  const [entity, setEntity] = useState('contacts');
  const [result, setResult] = useState<{ created: number; failed: number; errors: string[] } | null>(null);
  async function onFile(file: File) {
    if (file.size > 5 * 1024 * 1024) { toast.error('File is larger than 5 MB'); return; }
    const rows = parseCsv(await file.text());
    if (rows.length < 2) { toast.error('The file has no data rows'); return; }
    const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
    const data = rows.slice(1, maxRows + 1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
    const r = await a.run(importAction(entity, data));
    if (r && typeof r === 'object') setResult(r as typeof result);
  }
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">Import from CSV</h2>
      <p className="mb-4 text-sm text-ink-3">First row must be column names matching field names (e.g. first_name, last_name, email). Up to {maxRows} rows.</p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={entity} onChange={(e) => setEntity(e.target.value)} className={`${cls} w-40`} aria-label="Import into">
          <option value="contacts">Contacts</option><option value="companies">Companies</option><option value="leads">Leads</option><option value="products">Products</option>
        </select>
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-ctl bg-ink px-3 text-[13px] font-medium text-paper">
          <Upload className="size-3.5" />{a.busy ? 'Importing…' : 'Choose CSV file'}
          <input type="file" accept=".csv,text/csv" className="sr-only" disabled={a.busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
        </label>
      </div>
      {result && (
        <div className="mt-4 rounded-ctl bg-side p-3 text-sm" role="status">
          <p><b>{result.created}</b> imported · <b>{result.failed}</b> failed</p>
          {result.errors.map((e) => <p key={e} className="text-xs text-critical">{e}</p>)}
        </div>
      )}
    </Card>
  );
}
