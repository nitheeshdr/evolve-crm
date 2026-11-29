import Link from 'next/link';
import { ReplaceSlot } from '@/components/evolve/Slots';
import { FileText, Package } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { refOptions } from '@/lib/crm/data';
import { listQuotes, QUOTE_STATUSES } from '@/lib/crm/quotes';
import { getSettings } from '@/lib/crm/settings';
import { FilterPills, type SearchParams } from '@/components/crm/EntityListPage';
import { NewQuoteButton } from '@/components/crm/QuoteEditor';
import { date, humanize, money } from '@/components/crm/format';
import { Badge, EmptyState, PageHeader } from '@/components/ui';

export const metadata = { title: 'Quotes' };

export default async function QuotesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const status = typeof sp.status === 'string' ? sp.status : undefined;
  const crm = await requireCrm();
  const [quotes, refs, settings] = await Promise.all([listQuotes(crm, status), refOptions(crm, ['contacts', 'companies', 'deals']), getSettings(crm)]);
  return (
    <ReplaceSlot crm={crm} module="quotes" core={sp.core === '1'}>
      <PageHeader icon={FileText} title="Quotes" subtitle={`${quotes.length} quotes`}
        actions={<>
          <Link href="/products" className="inline-flex h-8 items-center gap-1.5 rounded-ctl border border-line px-3 text-[13px] font-medium hover:bg-hover"><Package className="size-3.5" />Products</Link>
          <NewQuoteButton refs={refs} />
        </>} />
      <div className="mb-4"><FilterPills param="status" base="/quotes" current={status} options={QUOTE_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} /></div>
      {quotes.length === 0 ? <EmptyState icon={FileText} title="No quotes yet" hint="Create a quote with line items, discount and GST." /> : (
        <div className="overflow-x-auto rounded-card border border-line bg-raised">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-ink-3">
              {['Number', 'Title', 'Customer', 'Status', 'Valid until', 'Total'].map((h) => <th key={h} className={`px-4 py-2.5 font-medium ${h === 'Total' ? 'text-right' : ''}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {quotes.map((q) => (
                <tr key={q.id} className="border-b border-line last:border-0 hover:bg-hover">
                  <td className="px-4 py-2.5 font-mono text-[13px]"><Link href={`/quotes/${q.id}`} className="hover:underline">{q.number}</Link></td>
                  <td className="px-4 py-2.5"><Link href={`/quotes/${q.id}`} className="font-medium hover:underline">{q.title}</Link></td>
                  <td className="px-4 py-2.5 text-ink-2">{q.company ?? q.contact ?? '—'}</td>
                  <td className="px-4 py-2.5"><Badge tone={q.status === 'accepted' ? 'success' : q.status === 'rejected' ? 'critical' : q.status === 'sent' ? 'coral' : 'neutral'}>{humanize(q.status)}</Badge></td>
                  <td className="px-4 py-2.5 text-ink-2">{date(q.valid_until)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{money(q.total, settings.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ReplaceSlot>
  );
}
