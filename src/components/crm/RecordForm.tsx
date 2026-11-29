'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Sparkles } from 'lucide-react';
import { ENTITIES, type EntityKey, type Field, type Option } from '@/lib/crm/entities';
import { saveRecord } from '@/app/(app)/actions';
import { Button, Field as FieldWrap, Input } from '@/components/ui';
import { humanize, toDateInput, toLocalInput } from './format';

export type FormContext = {
  refs: Record<string, Option[]>;           // keyed by table: companies, contacts, deals, pipeline_stages
  members: { id: string; name: string }[];
  extras: { name: string; type: string }[]; // AI-added columns
};

const inputCls = 'h-9 w-full rounded-ctl border border-line bg-raised px-3 text-sm text-ink focus:border-line-3 focus:outline-none';

function refKey(f: Field) {
  return f.name === 'stage_id' ? 'pipeline_stages' : f.ref!;
}

function initialValue(f: Field, v: unknown) {
  if (v === null || v === undefined) return '';
  if (f.type === 'datetime') return toLocalInput(v);
  if (f.type === 'date') return toDateInput(v);
  if (f.type === 'tags') return Array.isArray(v) ? v.join(', ') : String(v);
  return String(v);
}

function extraInputType(t: string) {
  if (/int|numeric|double|real/.test(t)) return 'number';
  if (t === 'date') return 'date';
  if (t.startsWith('timestamp')) return 'datetime-local';
  if (t === 'boolean') return 'checkbox';
  return 'text';
}

export function RecordForm({ entity, record, ctx, defaults, onDone }: {
  entity: EntityKey;
  record?: Record<string, unknown> | null;
  ctx: FormContext;
  defaults?: Record<string, string>;
  onDone: (id: string) => void;
}) {
  const def = ENTITIES[entity];
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fields = def.fields.filter((f) => f.form !== false && !f.readOnly);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = new FormData(e.currentTarget);
    const values: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = fd.get(f.name);
      values[f.name] = f.type === 'datetime' && raw ? new Date(String(raw)).toISOString() : raw ?? '';
    }
    const extras: Record<string, unknown> = {};
    for (const x of ctx.extras) {
      const raw = fd.get(`x__${x.name}`);
      extras[x.name] = x.type === 'boolean' ? (raw ? 'true' : 'false') : x.type.startsWith('timestamp') && raw ? new Date(String(raw)).toISOString() : raw ?? '';
    }
    const res = await saveRecord(entity, record?.id ? String(record.id) : null, values, extras);
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    toast(record?.id ? `${def.singular} updated` : `${def.singular} created`);
    router.refresh();
    onDone(res.data!.id);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" data-testid="record-form">
      {fields.map((f) => {
        const value = initialValue(f, record ? record[f.name] : (defaults?.[f.name] ?? f.default));
        const label = f.required ? `${f.label} *` : f.label;
        let control;
        switch (f.type) {
          case 'textarea':
            control = <textarea name={f.name} defaultValue={value} maxLength={f.max} rows={4} className={`${inputCls} h-auto py-2`} />;
            break;
          case 'select':
            control = (
              <select name={f.name} defaultValue={value || (f.required ? f.options?.[0]?.value : '')} className={inputCls} required={f.required}>
                {!f.required && <option value="">—</option>}
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            );
            break;
          case 'ref':
            control = (
              <select name={f.name} defaultValue={value} className={inputCls} required={f.required}>
                {!f.required && <option value="">—</option>}
                {(ctx.refs[refKey(f)] ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            );
            break;
          case 'user':
            control = (
              <select name={f.name} defaultValue={value} className={inputCls}>
                <option value="">{record ? 'Unassigned' : 'Me'}</option>
                {ctx.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            );
            break;
          default: {
            const type = { email: 'email', tel: 'tel', url: 'url', number: 'number', money: 'number', percent: 'number', date: 'date', datetime: 'datetime-local' }[f.type as string] ?? 'text';
            control = (
              <Input name={f.name} type={type} defaultValue={value} required={f.required} maxLength={f.max && type === 'text' ? f.max : undefined}
                min={f.min} max={type === 'number' ? f.max : undefined} step={f.type === 'money' || f.type === 'percent' ? '0.01' : undefined}
                placeholder={f.type === 'tags' ? 'comma, separated' : f.placeholder} />
            );
          }
        }
        return <FieldWrap key={f.name} label={label}>{control}</FieldWrap>;
      })}

      {ctx.extras.length > 0 && (
        <div className="rounded-card border border-dashed border-line-2 p-4">
          <p className="mb-3 flex items-center gap-1.5 text-xs font-medium text-ink-3"><Sparkles className="size-3.5 text-coral" /> Fields added by your AI add-ons</p>
          <div className="space-y-4">
            {ctx.extras.map((x) => {
              const t = extraInputType(x.type);
              const v = record?.[x.name];
              return (
                <FieldWrap key={x.name} label={humanize(x.name)}>
                  {t === 'checkbox'
                    ? <input type="checkbox" name={`x__${x.name}`} defaultChecked={v === true} className="size-4" />
                    : <Input name={`x__${x.name}`} type={t} defaultValue={t === 'datetime-local' ? toLocalInput(v) : t === 'date' ? toDateInput(v) : v == null ? '' : String(v)} step={t === 'number' ? 'any' : undefined} />}
                </FieldWrap>
              );
            })}
          </div>
        </div>
      )}

      {error && <p role="alert" className="rounded-ctl bg-critical-wash px-3 py-2 text-sm text-critical">{error}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : record?.id ? 'Save changes' : `Create ${def.singular.toLowerCase()}`}</Button>
      </div>
    </form>
  );
}
