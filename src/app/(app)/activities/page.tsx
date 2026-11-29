import Link from 'next/link';
import { ReplaceSlot } from '@/components/evolve/Slots';
import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { listActivities } from '@/lib/crm/domain';
import { formContext, type SearchParams } from '@/components/crm/EntityListPage';
import { ActivityRow, type Activity } from '@/components/crm/Activities';
import { NewRecordButton } from '@/components/crm/RecordButtons';
import { Card, EmptyState, PageHeader, cx } from '@/components/ui';

export const metadata = { title: 'Activities' };

const VIEWS = [
  ['open', 'All open'], ['today', 'Today'], ['overdue', 'Overdue'], ['upcoming', 'Upcoming'], ['mine', 'Assigned to me'], ['done', 'Completed'], ['calendar', 'Calendar'],
] as const;

function monthBounds(ym?: string) {
  const now = new Date();
  const [y, m] = ym && /^\d{4}-\d{2}$/.test(ym) ? ym.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1];
  const from = new Date(y, m - 1, 1);
  const to = new Date(y, m, 1);
  const prev = new Date(y, m - 2, 1);
  const next = new Date(y, m, 1);
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return { from, to, prevKey: key(prev), nextKey: key(next), label: from.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
}

export default async function ActivitiesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view = typeof sp.view === 'string' && VIEWS.some(([v]) => v === sp.view) ? sp.view : 'open';
  const crm = await requireCrm();
  const members = Object.fromEntries(crm.members.map((m) => [m.id, m.name]));
  const ctx = await formContext(crm, 'activities');

  const tabs = (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line pb-2">
      {VIEWS.map(([v, label]) => (
        <Link key={v} href={`/activities?view=${v}`}
          className={cx('inline-flex h-[26px] shrink-0 items-center rounded-full px-2.5 text-[12.5px]', view === v ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-hover')}>{label}</Link>
      ))}
    </div>
  );

  let body: React.ReactNode;
  if (view === 'calendar') {
    const b = monthBounds(typeof sp.month === 'string' ? sp.month : undefined);
    const items = await listActivities(crm, 'range', b.from, b.to);
    const startPad = (b.from.getDay() + 6) % 7; // Monday first
    const days = new Date(b.to.getTime() - 86400000).getDate();
    const cells = [...Array(startPad).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
    const today = new Date();
    body = (
      <Card className="p-3">
        <div className="mb-3 flex items-center justify-between px-1">
          <h2 className="text-[15px] font-semibold">{b.label}</h2>
          <div className="flex gap-1">
            <Link aria-label="Previous month" href={`/activities?view=calendar&month=${b.prevKey}`} className="flex size-8 items-center justify-center rounded-ctl hover:bg-hover"><ChevronLeft className="size-4" /></Link>
            <Link aria-label="Next month" href={`/activities?view=calendar&month=${b.nextKey}`} className="flex size-8 items-center justify-center rounded-ctl hover:bg-hover"><ChevronRight className="size-4" /></Link>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-ctl border border-line bg-line text-xs">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="bg-side px-2 py-1.5 font-medium text-ink-3">{d}</div>)}
          {cells.map((d, i) => {
            const list = d ? items.filter((a) => new Date(String(a.due_at)).getDate() === d) : [];
            const isToday = d && today.getFullYear() === b.from.getFullYear() && today.getMonth() === b.from.getMonth() && today.getDate() === d;
            return (
              <div key={i} className={cx('min-h-[92px] bg-raised p-1.5', !d && 'bg-side')}>
                {d && <span className={cx('inline-flex size-5 items-center justify-center rounded-full', isToday && 'bg-ink text-paper')}>{d}</span>}
                {list.slice(0, 3).map((a) => (
                  <p key={a.id} className={cx('mt-1 truncate rounded px-1 py-0.5', a.done_at ? 'text-ink-4 line-through' : 'bg-hover')} title={a.subject}>{a.subject}</p>
                ))}
                {list.length > 3 && <p className="mt-1 px-1 text-ink-4">+{list.length - 3} more</p>}
              </div>
            );
          })}
        </div>
      </Card>
    );
  } else {
    const items = await listActivities(crm, view);
    body = items.length === 0
      ? <EmptyState icon={CalendarCheck} title="Nothing here" hint="No activities in this view." />
      : <Card className="p-0"><ul>{items.map((a) => <ActivityRow key={a.id} a={a as unknown as Activity} members={members} />)}</ul></Card>;
  }

  return (
    <ReplaceSlot crm={crm} module="activities" core={sp.core === '1'}>
      <PageHeader icon={CalendarCheck} title="Activities" subtitle="Tasks, calls, meetings and notes" actions={<NewRecordButton entity="activities" ctx={ctx} />} />
      {tabs}
      {body}
    </ReplaceSlot>
  );
}
