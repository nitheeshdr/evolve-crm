import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { getRecord } from '@/lib/crm/data';
import { ENTITIES, type EntityKey } from '@/lib/crm/entities';
import { related, timeline } from '@/lib/crm/domain';
import { Card } from '@/components/ui';
import { DeleteRecordButton, EditRecordButton } from './RecordButtons';
import { Cell, formContext } from './EntityListPage';
import { ActivityRow, QuickActivity, type Activity } from './Activities';
import { humanize } from './format';
import { RecordTabs } from '@/components/evolve/Slots';

const LINK_COL: Partial<Record<EntityKey, 'contact_id' | 'company_id' | 'deal_id'>> = { contacts: 'contact_id', companies: 'company_id', deals: 'deal_id' };
const RELATED_HREF: Record<string, string> = { contacts: '/contacts', deals: '/deals', tickets: '/tickets', quotes: '/quotes' };

export async function EntityDetail({ entity, id, children, tabs }: {
  entity: 'contacts' | 'companies' | 'deals' | 'tickets'; id: string; children?: React.ReactNode; tabs?: React.ReactNode;
}) {
  const crm = await requireCrm();
  const def = ENTITIES[entity];
  const rec = await getRecord(crm, entity, id);
  if (!rec) notFound();
  const { row, extras } = rec;
  const ctx = await formContext(crm, entity, extras);
  const activities = entity === 'tickets' ? [] : await timeline(crm, entity, id);
  const rel = entity === 'tickets' ? {} : await related(crm, entity, id);
  const members = Object.fromEntries(crm.members.map((m) => [m.id, m.name]));
  const link = LINK_COL[entity];

  return (
    <>
      <Link href={`/${entity}`} className="mb-4 inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink"><ChevronLeft className="size-4" />{def.label}</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.022em]">{String(row.__title)}</h1>
          <p className="mt-1 text-base text-ink-3">{def.singular}{row.company_id__label ? ` · ${row.company_id__label}` : ''}</p>
        </div>
        <div className="flex gap-2">
          <EditRecordButton entity={entity} record={row} ctx={ctx} />
          <DeleteRecordButton entity={entity} id={id} redirectTo={`/${entity}`} />
        </div>
      </div>

      {children}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="space-y-4">
          <Card>
            <h2 className="mb-3 text-[15px] font-semibold">Details</h2>
            <dl className="grid grid-cols-[130px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
              {def.fields.filter((f) => f.type !== 'textarea').map((f) => (
                <div key={f.name} className="contents"><dt className="text-ink-3">{f.label}</dt><dd className="min-w-0 break-words"><Cell f={f} row={row} crm={crm} /></dd></div>
              ))}
              {extras.map((x) => (
                <div key={x.name} className="contents"><dt className="text-coral">{humanize(x.name)}</dt><dd>{row[x.name] == null ? <span className="text-ink-4">—</span> : String(row[x.name])}</dd></div>
              ))}
            </dl>
            {def.fields.filter((f) => f.type === 'textarea' && row[f.name]).map((f) => (
              <div key={f.name} className="mt-4"><p className="mb-1 text-sm text-ink-3">{f.label}</p><p className="text-sm whitespace-pre-wrap">{String(row[f.name])}</p></div>
            ))}
          </Card>
          {Object.entries(rel).map(([k, items]) => (
            <Card key={k}>
              <h2 className="mb-2 text-[15px] font-semibold">{humanize(k)} <span className="font-normal text-ink-4">{items.length}</span></h2>
              {items.length === 0 ? <p className="text-sm text-ink-4">None yet.</p> : (
                <ul className="divide-y divide-line">
                  {items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-2 py-2 text-sm">
                      <Link href={`${RELATED_HREF[k]}/${i.id}`} className="truncate hover:underline underline-offset-4">{i.title}</Link>
                      <span className="shrink-0 text-ink-4">{i.meta ? humanize(i.meta) : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          {tabs}
          <RecordTabs crm={crm} entity={entity} recordId={id} />
          {link && <QuickActivity link={{ [link]: id }} />}
          {entity !== 'tickets' && (
            <Card className="p-0">
              <h2 className="px-4 pt-4 pb-2 text-[15px] font-semibold">Timeline</h2>
              {activities.length === 0 ? <p className="px-4 pb-4 text-sm text-ink-4">No activity yet. Add a note or schedule a call above.</p> : (
                <ul>{activities.map((a) => <ActivityRow key={a.id} a={a as unknown as Activity} members={members} />)}</ul>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
