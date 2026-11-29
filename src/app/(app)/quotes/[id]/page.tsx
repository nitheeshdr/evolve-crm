import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { canEdit, requireCrm } from '@/lib/crm/context';
import { refOptions } from '@/lib/crm/data';
import { getQuote } from '@/lib/crm/quotes';
import { getSettings } from '@/lib/crm/settings';
import { QuoteEditor } from '@/components/crm/QuoteEditor';

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const crm = await requireCrm();
  const data = await getQuote(crm, (await params).id);
  if (!data) notFound();
  const [refs, settings] = await Promise.all([refOptions(crm, ['contacts', 'companies', 'deals']), getSettings(crm)]);
  return (
    <>
      <Link href="/quotes" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink"><ChevronLeft className="size-4" />Quotes</Link>
      <div className="mb-6">
        <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.022em]">{data.quote.title}</h1>
        <p className="mt-1 font-mono text-sm text-ink-3">{data.quote.number}</p>
      </div>
      <QuoteEditor quote={data.quote} items={data.items} products={data.products} refs={refs} currency={settings.currency}
        canEdit={canEdit(crm, data.quote.owner_id)} />
    </>
  );
}
