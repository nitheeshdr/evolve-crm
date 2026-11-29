import Link from 'next/link';
import { Search } from 'lucide-react';
import { requireCrm, type Crm } from '@/lib/crm/context';
import { extraColumns, listRecords, refOptions, tx, type Row } from '@/lib/crm/data';
import { ENTITIES, type EntityKey, type Field } from '@/lib/crm/entities';
import { ALL_NAV } from '@/lib/nav';
import { Badge, EmptyState, PageHeader } from '@/components/ui';
import { DeleteRecordButton, EditRecordButton, NewRecordButton } from './RecordButtons';
import type { FormContext } from './RecordForm';
import { date, dateTime, humanize, money } from './format';
import { ReplaceSlot } from '@/components/evolve/Slots';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function formContext(crm: Crm, key: EntityKey, extras?: { name: string; type: string }[]): Promise<FormContext> {
  const def = ENTITIES[key];
  const tables = new Set<'companies' | 'contacts' | 'deals' | 'pipeline_stages'>();
  for (const f of def.fields) {
    if (f.type !== 'ref') continue;
    tables.add(f.name === 'stage_id' ? 'pipeline_stages' : (f.ref as 'companies' | 'contacts' | 'deals'));
  }
  const refs = tables.size ? await refOptions(crm, [...tables]) : {};
  const ex = extras ?? await tx(crm, (c) => extraColumns(c, def.table));
  return { refs, members: crm.members.map((m) => ({ id: m.id, name: m.name })), extras: ex };
}

const TONE: Record<string, 'success' | 'coral' | 'critical' | 'neutral'> = {
  urgent: 'critical', high: 'coral', qualified: 'success', converted: 'success', customer: 'success',
  resolved: 'success', closed: 'neutral', open: 'coral', unqualified: 'critical', churned: 'critical',
};

export function Cell({ f, row, crm }: { f: Field; row: Row; crm: Crm }) {
  const v = row[f.name];
  if (v === null || v === undefined || v === '') return <span className="text-ink-4">—</span>;
  switch (f.type) {
    case 'money': return <span className="tabular-nums">{money(v)}</span>;
    case 'percent': return <span className="tabular-nums">{Number(v)}%</span>;
    case 'date': return <>{date(v)}</>;
    case 'datetime': {
      const overdue = new Date(String(v)).getTime() < Date.now() && !row.done_at && !['resolved', 'closed'].includes(String(row.status));
      return <span className={overdue ? 'text-[var(--overdue)]' : ''}>{dateTime(v)}</span>;
    }
    case 'select': return <Badge tone={TONE[String(v)] ?? 'neutral'}>{humanize(String(v))}</Badge>;
    case 'ref': return <>{String(row[`${f.name}__label`] ?? '—')}</>;
    case 'user': return <>{crm.members.find((m) => m.id === v)?.name ?? 'Former member'}</>;
    case 'number': return <span className="tabular-nums">{String(v)}</span>;
    case 'tags': return <>{(v as string[]).map((t) => <Badge key={t}>{t}</Badge>)}</>;
    default: return <>{String(v)}</>;
  }
}

export async function EntityListPage({ entity, searchParams, subtitle, actions, filterBar, rowActions, belowHeader }: {
  entity: EntityKey; searchParams: SearchParams; subtitle?: string; actions?: React.ReactNode; filterBar?: React.ReactNode; belowHeader?: React.ReactNode;
  rowActions?: (row: Row) => React.ReactNode;
}) {
  const crm = await requireCrm();
  const def = ENTITIES[entity];
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const filters = Object.fromEntries(def.filters.map((k) => [k, str(k) ?? '']));
  const data = await listRecords(crm, entity, { q: str('q'), page: Number(str('page') ?? 1), filters });
  const ctx = await formContext(crm, entity, data.extras);
  const cols = def.fields.filter((f) => f.list);
  const nav = ALL_NAV.find((n) => n.key === entity);
  const qs = (page: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === 'string' && k !== 'page') p.set(k, v);
    p.set('page', String(page));
    return `?${p}`;
  };

  return (
    <ReplaceSlot crm={crm} module={entity} core={str('core') === '1'}>
      <PageHeader icon={nav?.icon} title={def.label} subtitle={subtitle ?? `${data.total} ${data.total === 1 ? def.singular.toLowerCase() : def.label.toLowerCase()}`}
        actions={<>{actions}<NewRecordButton entity={entity} ctx={ctx} /></>} />
      {belowHeader}

      <form className="mb-4 flex flex-wrap items-center gap-2" role="search">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-4" />
          <input name="q" defaultValue={str('q') ?? ''} placeholder={`Search ${def.label.toLowerCase()}…`} maxLength={100}
            className="h-9 w-full rounded-ctl border border-line bg-raised pr-3 pl-9 text-sm focus:border-line-3 focus:outline-none" />
        </div>
        {Object.entries(filters).filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {filterBar}
      </form>

      {data.rows.length === 0 ? (
        <EmptyState icon={nav?.icon ?? Search} title={str('q') ? 'No matches' : `No ${def.label.toLowerCase()} yet`}
          hint={str('q') ? 'Try a different search.' : `Create your first ${def.singular.toLowerCase()} to get started.`} />
      ) : (
        <div className="overflow-x-auto rounded-card border border-line bg-raised">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-3">
                {cols.map((f, i) => <th key={f.name} className="px-4 py-2.5 font-medium whitespace-nowrap">{i === 0 && def.hasDetailPage ? 'Name' : f.label}</th>)}
                {data.extras.map((x) => <th key={x.name} className="px-4 py-2.5 font-medium whitespace-nowrap text-coral">{humanize(x.name)}</th>)}
                <th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.id} className="group border-b border-line last:border-0 hover:bg-hover">
                  {cols.map((f, i) => (
                    <td key={f.name} className="px-4 py-2.5 whitespace-nowrap">
                      {i === 0 && def.hasDetailPage
                        ? <Link href={`/${entity}/${row.id}`} className="font-medium hover:underline underline-offset-4">{String(row.__title ?? row[f.name])}</Link>
                        : i === 0 ? <span className="font-medium">{String(row[f.name] ?? '')}</span> : <Cell f={f} row={row} crm={crm} />}
                    </td>
                  ))}
                  {data.extras.map((x) => <td key={x.name} className="px-4 py-2.5 whitespace-nowrap">{row[x.name] == null ? <span className="text-ink-4">—</span> : String(row[x.name])}</td>)}
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                    <span className="inline-flex items-center opacity-60 group-hover:opacity-100">
                      {rowActions?.(row)}
                      <EditRecordButton entity={entity} record={row} ctx={ctx} compact />
                      <DeleteRecordButton entity={entity} id={row.id} compact />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm text-ink-3" aria-label="Pagination">
          <span>Page {data.page} of {data.pages}</span>
          <span className="flex gap-2">
            {data.page > 1 && <Link className="rounded-ctl border border-line px-3 py-1.5 hover:bg-hover" href={qs(data.page - 1)}>Previous</Link>}
            {data.page < data.pages && <Link className="rounded-ctl border border-line px-3 py-1.5 hover:bg-hover" href={qs(data.page + 1)}>Next</Link>}
          </span>
        </nav>
      )}
    </ReplaceSlot>
  );
}

/** Simple link-based filter pills (design: 26px rounded pills). */
export function FilterPills({ param, options, current, base }: { param: string; options: { value: string; label: string }[]; current?: string; base: string }) {
  return (
    <div className="flex flex-wrap gap-1">
      {[{ value: '', label: 'All' }, ...options].map((o) => {
        const active = (current ?? '') === o.value;
        return (
          <Link key={o.value} href={o.value ? `${base}?${param}=${encodeURIComponent(o.value)}` : base}
            className={`inline-flex h-[26px] items-center rounded-full px-2.5 text-[12.5px] ${active ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-hover'}`}>
            {o.label}
          </Link>
        );
      })}
    </div>
  );
}
