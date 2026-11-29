import Link from 'next/link';
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { dashboard } from '@/lib/crm/domain';
import { Card } from '@/components/ui';
import { BarList, Stat } from '@/components/crm/Charts';
import { ActivityRow, type Activity } from '@/components/crm/Activities';
import { compactMoney, humanize, relative } from '@/components/crm/format';
import { DashboardWidgets } from '@/components/evolve/Slots';

export const metadata = { title: 'Home' };

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default async function Dashboard() {
  const crm = await requireCrm();
  const { kpi, byStage, mine, recent } = await dashboard(crm);
  const members = Object.fromEntries(crm.members.map((m) => [m.id, m.name]));
  const closed = kpi.won90 + kpi.lost90;
  const winRate = closed ? Math.round((kpi.won90 / closed) * 100) : null;

  return (
    <>
      <div className="mb-8">
        <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.022em]">{greeting()}, {crm.user.name.split(' ')[0]}</h1>
        <p className="mt-1 text-base text-ink-3">{crm.org.name}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open pipeline" value={compactMoney(kpi.open_value)} hint={`${kpi.open_count} deals · ${compactMoney(kpi.weighted)} weighted`} />
        <Stat label="Won this month" value={compactMoney(kpi.won_month)} hint={winRate === null ? 'No closed deals in 90 days' : `${winRate}% win rate (90 days)`} />
        <Stat label="Tasks due today" value={String(kpi.due_today)} hint={kpi.overdue ? `${kpi.overdue} overdue` : 'Nothing overdue'} tone={kpi.overdue ? 'critical' : 'success'} />
        <Stat label="Open tickets" value={String(kpi.open_tickets)} hint={kpi.breached_tickets ? `${kpi.breached_tickets} past SLA` : 'All within SLA'} tone={kpi.breached_tickets ? 'critical' : 'success'} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold">Pipeline by stage</h2>
            <Link href="/deals" className="text-xs text-ink-3 hover:text-ink">Open board</Link>
          </div>
          <BarList ariaLabel="Deal value by pipeline stage"
            data={byStage.map((s) => ({ label: s.name, value: s.value, display: compactMoney(s.value), note: `${s.deals} deals` }))} />
        </Card>
        <Card className="p-0">
          <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
            <h2 className="text-[15px] font-semibold">My upcoming activities</h2>
            <Link href="/activities?view=mine" className="text-xs text-ink-3 hover:text-ink">All</Link>
          </div>
          {mine.length === 0 ? <p className="px-4 pb-4 text-sm text-ink-4">You are all caught up.</p>
            : <ul>{mine.map((a) => <ActivityRow key={a.id} a={a as unknown as Activity} members={members} />)}</ul>}
        </Card>
      </div>

      <DashboardWidgets crm={crm} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <h2 className="mb-2 text-[15px] font-semibold">Recent changes</h2>
          {recent.length === 0 ? <p className="text-sm text-ink-4">No changes yet.</p> : (
            <ul className="divide-y divide-line text-sm">
              {recent.map((r, i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span className="truncate">
                    <b className="font-medium">{members[r.actor_id] ?? 'Someone'}</b> {r.action}d {humanize(r.entity).replace(/s$/, '').toLowerCase()}
                    {r.entity_id && ['contacts', 'companies', 'deals', 'tickets'].includes(r.entity) && (
                      <> · <Link className="text-ink-3 hover:underline" href={`/${r.entity}/${r.entity_id}`}>#{r.entity_id}</Link></>
                    )}
                  </span>
                  <span className="shrink-0 text-ink-4">{relative(r.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <Card>
            <div className="mb-2 flex items-center gap-2"><Sparkles className="size-4 text-coral" /><h2 className="text-[15px] font-semibold">Evolve Studio</h2></div>
            <p className="text-sm text-ink-3">Describe a feature in plain language. It is built, tested and deployed for this workspace only.</p>
            <Link href="/studio" className="mt-3 inline-flex items-center gap-1 text-sm font-medium hover:underline underline-offset-4">Open studio <ArrowRight className="size-3.5" /></Link>
          </Card>
          <Card>
            <div className="mb-2 flex items-center gap-2"><ShieldCheck className="size-4 text-success" /><h2 className="text-[15px] font-semibold">Isolated workspace</h2></div>
            <p className="text-sm text-ink-3">{kpi.contacts} contacts · {kpi.open_leads} open leads. Your data lives in its own schema with its own access role.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
