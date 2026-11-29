import Link from 'next/link';
import { ReplaceSlot } from '@/components/evolve/Slots';
import { ChartColumn, Download } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { reports } from '@/lib/crm/reports';
import { getSettings } from '@/lib/crm/settings';
import type { SearchParams } from '@/components/crm/EntityListPage';
import { BarList, ColumnChart, Stat } from '@/components/crm/Charts';
import { compactMoney, humanize } from '@/components/crm/format';
import { Card, PageHeader, cx } from '@/components/ui';

export const metadata = { title: 'Reports' };
const RANGES = [30, 90, 365];

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const days = RANGES.includes(Number(sp.days)) ? Number(sp.days) : 90;
  const crm = await requireCrm();
  const [r, { currency }] = await Promise.all([reports(crm, days), getSettings(crm)]);
  const name = (id: string | null) => (id ? crm.members.find((m) => m.id === id)?.name ?? 'Former member' : 'Unassigned');
  const closed = r.win.won + r.win.lost;
  const cm = (v: number) => compactMoney(v, currency);

  return (
    <ReplaceSlot crm={crm} module="reports" core={sp.core === '1'}>
      <PageHeader icon={ChartColumn} title="Reports" subtitle={`Last ${days} days`}
        actions={<div className="flex items-center gap-1">
          {RANGES.map((d) => (
            <Link key={d} href={`/reports?days=${d}`} className={cx('inline-flex h-[26px] items-center rounded-full px-2.5 text-[12.5px]', d === days ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-hover')}>
              {d === 365 ? '1 year' : `${d} days`}
            </Link>
          ))}
          <Link href="/settings/data" className="ml-2 inline-flex h-8 items-center gap-1.5 rounded-ctl border border-line px-3 text-[13px] font-medium hover:bg-hover"><Download className="size-3.5" />Export</Link>
        </div>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Win rate" value={closed ? `${Math.round((r.win.won / closed) * 100)}%` : '—'} hint={`${r.win.won} won · ${r.win.lost} lost`} />
        <Stat label="Average won deal" value={r.win.won ? cm(r.win.avg_won) : '—'} />
        <Stat label="Sales cycle" value={r.win.won ? `${Math.round(r.win.cycle_days)} days` : '—'} hint="Created to won" />
        <Stat label="Open pipeline" value={cm(r.funnel.filter((f) => f.kind === 'open').reduce((a, f) => a + f.value, 0))} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold">Revenue won by month</h2>
          <ColumnChart ariaLabel="Revenue won per month, last 12 months" data={r.revenue.map((m) => ({ label: m.label, value: m.value, display: cm(m.value) }))} />
        </Card>
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold">Deals by stage</h2>
          <BarList ariaLabel="Number of deals per pipeline stage" data={r.funnel.map((f) => ({ label: f.name, value: f.n, display: String(f.n), note: cm(f.value) }))} />
        </Card>
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold">Won revenue by owner</h2>
          {r.byOwner.length === 0 ? <p className="text-sm text-ink-4">No deals yet.</p>
            : <BarList ariaLabel="Won deal value per owner" data={r.byOwner.map((o) => ({ label: name(o.owner_id), value: o.won, display: cm(o.won), note: `${cm(o.open)} open` }))} />}
        </Card>
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold">Lead sources</h2>
          {r.sources.length === 0 ? <p className="text-sm text-ink-4">No leads in this period.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-ink-3"><th className="pb-2 font-medium">Source</th><th className="pb-2 text-right font-medium">Leads</th><th className="pb-2 text-right font-medium">Converted</th><th className="pb-2 text-right font-medium">Avg score</th></tr></thead>
              <tbody>{r.sources.map((s) => (
                <tr key={s.source} className="border-t border-line"><td className="py-2">{humanize(s.source)}</td><td className="py-2 text-right tabular-nums">{s.n}</td>
                  <td className="py-2 text-right tabular-nums">{s.converted} ({Math.round((s.converted / s.n) * 100)}%)</td><td className="py-2 text-right tabular-nums">{Math.round(s.score)}</td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold">Activities completed</h2>
          {r.activity.length === 0 ? <p className="text-sm text-ink-4">Nothing completed in this period.</p>
            : <BarList ariaLabel="Completed activities per person" data={r.activity.map((a) => ({ label: name(a.owner_id), value: a.n, display: String(a.n) }))} />}
        </Card>
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold">Support load</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-ink-3"><th className="pb-2 font-medium">Priority</th><th className="pb-2 text-right font-medium">Open</th><th className="pb-2 text-right font-medium">Past SLA</th><th className="pb-2 text-right font-medium">Avg resolution</th></tr></thead>
            <tbody>{r.tickets.map((t) => (
              <tr key={t.priority} className="border-t border-line"><td className="py-2">{humanize(t.priority)}</td><td className="py-2 text-right tabular-nums">{t.open}</td>
                <td className={cx('py-2 text-right tabular-nums', t.breached > 0 && 'text-critical')}>{t.breached}</td>
                <td className="py-2 text-right tabular-nums">{t.hours ? `${Math.round(t.hours)} h` : '—'}</td></tr>
            ))}</tbody>
          </table>
        </Card>
      </div>
    </ReplaceSlot>
  );
}
