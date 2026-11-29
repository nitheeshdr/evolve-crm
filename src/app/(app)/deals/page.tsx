import Link from 'next/link';
import { Kanban, List } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { pipelineBoard } from '@/lib/crm/domain';
import { EntityListPage, formContext, type SearchParams } from '@/components/crm/EntityListPage';
import { DealsBoard } from '@/components/crm/DealsBoard';
import { NewRecordButton } from '@/components/crm/RecordButtons';
import { compactMoney } from '@/components/crm/format';
import { PageHeader, cx } from '@/components/ui';
import { ReplaceSlot } from '@/components/evolve/Slots';

export const metadata = { title: 'Deals' };

function ViewTabs({ view }: { view: 'board' | 'list' }) {
  const tab = (v: 'board' | 'list', Icon: typeof List, label: string) => (
    <Link href={v === 'board' ? '/deals' : '/deals?view=list'}
      className={cx('inline-flex h-9 items-center gap-1.5 border-b-2 px-1 text-[13px] font-medium', view === v ? 'border-ink text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
      <Icon className="size-4" />{label}
    </Link>
  );
  return <div className="mb-5 flex gap-4 border-b border-line">{tab('board', Kanban, 'Board')}{tab('list', List, 'List')}</div>;
}

export default async function DealsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  if (sp.view === 'list') {
    return <EntityListPage entity="deals" searchParams={searchParams} belowHeader={<ViewTabs view="list" />} />;
  }
  const crm = await requireCrm();
  const core = sp.core === '1';
  const [{ stages, deals }, ctx] = await Promise.all([pipelineBoard(crm), formContext(crm, 'deals')]);
  const open = deals.filter((d) => stages.find((s) => s.id === d.stage_id)?.kind === 'open');
  const weighted = open.reduce((a, d) => a + d.value * (stages.find((s) => s.id === d.stage_id)?.probability ?? 0) / 100, 0);
  return (
    <ReplaceSlot crm={crm} module="deals" core={core}>
      <PageHeader icon={Kanban} title="Deals"
        subtitle={`${open.length} open · ${compactMoney(open.reduce((a, d) => a + d.value, 0))} pipeline · ${compactMoney(weighted)} weighted`}
        actions={<NewRecordButton entity="deals" ctx={ctx} goToDetail={false} />} />
      <ViewTabs view="board" />
      <DealsBoard stages={stages} deals={deals} members={Object.fromEntries(crm.members.map((m) => [m.id, m.name]))} />
    </ReplaceSlot>
  );
}
