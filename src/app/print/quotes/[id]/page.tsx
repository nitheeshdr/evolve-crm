import { notFound } from 'next/navigation';
import { requireCrm } from '@/lib/crm/context';
import { getQuote } from '@/lib/crm/quotes';
import { getSettings } from '@/lib/crm/settings';
import { date, money } from '@/components/crm/format';
import { PrintButton } from './PrintButton';

export const metadata = { title: 'Quote' };

export default async function PrintQuote({ params }: { params: Promise<{ id: string }> }) {
  const crm = await requireCrm();
  const data = await getQuote(crm, (await params).id);
  if (!data) notFound();
  const { quote: q, items, totals: t } = data;
  const { currency } = await getSettings(crm);
  return (
    <main className="mx-auto max-w-[800px] bg-white p-10 text-[#242424] print:p-0">
      <div className="mb-6 flex justify-end print:hidden"><PrintButton /></div>
      <header className="mb-10 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{crm.org.name}</h1>
          <p className="text-sm text-[#707070]">Quotation</p>
        </div>
        <div className="text-right text-sm">
          <p className="font-mono">{q.number}</p>
          <p>Date: {date(q.created_at)}</p>
          {q.valid_until && <p>Valid until: {date(q.valid_until)}</p>}
        </div>
      </header>
      <section className="mb-8 text-sm">
        <p className="text-[#707070]">Prepared for</p>
        <p className="font-medium">{q.company ?? q.contact ?? '—'}</p>
        {q.company && q.contact && <p>Attn: {q.contact}</p>}
        {q.contact_email && <p>{q.contact_email}</p>}
        {q.company_address && <p className="whitespace-pre-wrap">{q.company_address}</p>}
      </section>
      <h2 className="mb-3 text-lg font-semibold">{q.title}</h2>
      <table className="mb-6 w-full text-sm">
        <thead><tr className="border-b border-[#242424] text-left">
          <th className="py-2">Description</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Unit price</th><th className="py-2 text-right">GST</th><th className="py-2 text-right">Amount</th>
        </tr></thead>
        <tbody>
          {items.map((i, k) => (
            <tr key={k} className="border-b border-[#ebebeb]">
              <td className="py-2">{i.description}</td><td className="py-2 text-right">{i.quantity}</td>
              <td className="py-2 text-right">{money(i.unit_price, currency)}</td><td className="py-2 text-right">{i.tax_rate}%</td>
              <td className="py-2 text-right">{money(i.quantity * i.unit_price, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto w-72 space-y-1 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{money(t.subtotal, currency)}</dd></div>
        {t.discount > 0 && <div className="flex justify-between"><dt>Discount ({q.discount_pct}%)</dt><dd>− {money(t.discount, currency)}</dd></div>}
        <div className="flex justify-between"><dt>GST</dt><dd>{money(t.tax, currency)}</dd></div>
        <div className="flex justify-between border-t border-[#242424] pt-1 text-base font-semibold"><dt>Total</dt><dd>{money(t.total, currency)}</dd></div>
      </dl>
      {q.notes && <section className="mt-10 text-sm"><p className="mb-1 font-medium">Notes & terms</p><p className="whitespace-pre-wrap text-[#5c5c5c]">{q.notes}</p></section>}
    </main>
  );
}
