'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Plus, Printer, Trash2, X } from 'lucide-react';
import { createQuoteAction, deleteQuoteAction, saveQuoteAction } from '@/app/(app)/quotes/actions';
import { quoteTotals } from '@/lib/crm/quote-math';
import { Button, Field, Input } from '@/components/ui';
import { Sheet } from './Sheet';
import { money, toDateInput } from './format';

type Opt = { value: string; label: string };
type Product = { id: string; name: string; sku: string | null; price: number; tax_rate: number; unit: string };
type Line = { product_id: string | null; description: string; quantity: number; unit_price: number; tax_rate: number };
const cls = 'h-9 w-full rounded-ctl border border-line bg-raised px-3 text-sm focus:border-line-3 focus:outline-none';

export function NewQuoteButton({ refs }: { refs: Record<string, Opt[]> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  async function submit(fd: FormData) {
    setBusy(true);
    const res = await createQuoteAction(Object.fromEntries(fd));
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    router.push(`/quotes/${res.data}`);
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus className="size-3.5" />New quote</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="New quote">
        <form action={submit} className="space-y-4">
          <Field label="Title *"><Input name="title" required maxLength={200} placeholder="Annual subscription" /></Field>
          <Field label="Contact"><select name="contact_id" className={cls}><option value="">—</option>{refs.contacts?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
          <Field label="Company"><select name="company_id" className={cls}><option value="">—</option>{refs.companies?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
          <Field label="Deal"><select name="deal_id" className={cls}><option value="">—</option>{refs.deals?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
          {error && <p role="alert" className="rounded-ctl bg-critical-wash px-3 py-2 text-sm text-critical">{error}</p>}
          <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create quote'}</Button></div>
        </form>
      </Sheet>
    </>
  );
}

export function QuoteEditor({ quote, items: initialItems, products, refs, currency, canEdit }: {
  quote: Record<string, any>; items: Line[]; products: Product[]; refs: Record<string, Opt[]>; currency: string; canEdit: boolean;
}) {
  const router = useRouter();
  const [h, setH] = useState({
    title: quote.title as string, contact_id: quote.contact_id ?? '', company_id: quote.company_id ?? '', deal_id: quote.deal_id ?? '',
    valid_until: toDateInput(quote.valid_until), discount_pct: String(quote.discount_pct ?? 0), notes: quote.notes ?? '',
  });
  const [status, setStatus] = useState<string>(quote.status);
  const [items, setItems] = useState<Line[]>(initialItems.length ? initialItems : []);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const t = useMemo(() => quoteTotals(items.map((i) => ({ quantity: Number(i.quantity) || 0, unit_price: Number(i.unit_price) || 0, tax_rate: Number(i.tax_rate) || 0 })), Number(h.discount_pct) || 0), [items, h.discount_pct]);

  const setItem = (i: number, patch: Partial<Line>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const pickProduct = (i: number, id: string) => {
    const p = products.find((x) => x.id === id);
    setItem(i, p ? { product_id: p.id, description: p.name, unit_price: p.price, tax_rate: p.tax_rate } : { product_id: null });
  };

  async function save() {
    setBusy(true);
    const res = await saveQuoteAction({ id: quote.id, header: h, status, items });
    setBusy(false);
    if (!res.ok) { toast.error(res.error); return; }
    toast('Quote saved');
    router.refresh();
  }
  async function del() {
    const res = await deleteQuoteAction(quote.id);
    if (!res.ok) { toast.error(res.error); return; }
    router.push('/quotes');
  }

  const sel = (name: keyof typeof h, opts: Opt[]) => (
    <select value={h[name]} onChange={(e) => setH({ ...h, [name]: e.target.value })} className={cls} disabled={!canEdit}>
      <option value="">—</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 rounded-card border border-line bg-raised p-5 md:grid-cols-3">
        <Field label="Title"><Input value={h.title} onChange={(e) => setH({ ...h, title: e.target.value })} disabled={!canEdit} maxLength={200} /></Field>
        <Field label="Contact">{sel('contact_id', refs.contacts ?? [])}</Field>
        <Field label="Company">{sel('company_id', refs.companies ?? [])}</Field>
        <Field label="Deal">{sel('deal_id', refs.deals ?? [])}</Field>
        <Field label="Valid until"><Input type="date" value={h.valid_until} onChange={(e) => setH({ ...h, valid_until: e.target.value })} disabled={!canEdit} /></Field>
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={cls} disabled={!canEdit}>
            {['draft', 'sent', 'accepted', 'rejected'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </Field>
      </div>

      <div className="overflow-x-auto rounded-card border border-line bg-raised">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-3">
              <th className="px-3 py-2.5 font-medium">Product</th><th className="px-3 py-2.5 font-medium">Description</th>
              <th className="w-24 px-3 py-2.5 text-right font-medium">Qty</th><th className="w-32 px-3 py-2.5 text-right font-medium">Unit price</th>
              <th className="w-20 px-3 py-2.5 text-right font-medium">GST %</th><th className="w-32 px-3 py-2.5 text-right font-medium">Amount</th><th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  <select aria-label={`Line ${i + 1} product`} value={it.product_id ?? ''} onChange={(e) => pickProduct(i, e.target.value)} className={cls} disabled={!canEdit}>
                    <option value="">Custom</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2"><Input aria-label={`Line ${i + 1} description`} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} disabled={!canEdit} maxLength={500} /></td>
                <td className="px-3 py-2"><Input aria-label={`Line ${i + 1} quantity`} type="number" min={0.01} step="0.01" className="text-right" value={it.quantity} onChange={(e) => setItem(i, { quantity: Number(e.target.value) })} disabled={!canEdit} /></td>
                <td className="px-3 py-2"><Input aria-label={`Line ${i + 1} unit price`} type="number" min={0} step="0.01" className="text-right" value={it.unit_price} onChange={(e) => setItem(i, { unit_price: Number(e.target.value) })} disabled={!canEdit} /></td>
                <td className="px-3 py-2"><Input aria-label={`Line ${i + 1} GST`} type="number" min={0} max={100} step="0.01" className="text-right" value={it.tax_rate} onChange={(e) => setItem(i, { tax_rate: Number(e.target.value) })} disabled={!canEdit} /></td>
                <td className="px-3 py-2 text-right tabular-nums">{money((Number(it.quantity) || 0) * (Number(it.unit_price) || 0), currency)}</td>
                <td className="px-1">{canEdit && <button aria-label={`Remove line ${i + 1}`} onClick={() => setItems(items.filter((_, k) => k !== i))} className="flex size-7 items-center justify-center rounded-ctl text-ink-3 hover:bg-hover"><X className="size-3.5" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {canEdit && (
          <div className="border-t border-line p-2">
            <Button variant="ghost" onClick={() => setItems([...items, { product_id: null, description: '', quantity: 1, unit_price: 0, tax_rate: 18 }])}><Plus className="size-3.5" />Add line</Button>
          </div>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_320px]">
        <Field label="Notes / terms">
          <textarea value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} rows={5} maxLength={4000} disabled={!canEdit}
            className="w-full rounded-ctl border border-line bg-raised px-3 py-2 text-sm focus:border-line-3 focus:outline-none" />
        </Field>
        <dl className="space-y-2 rounded-card border border-line bg-raised p-4 text-sm">
          <div className="flex justify-between"><dt className="text-ink-3">Subtotal</dt><dd className="tabular-nums">{money(t.subtotal, currency)}</dd></div>
          <div className="flex items-center justify-between gap-2"><dt className="text-ink-3">Discount %</dt>
            <dd><Input aria-label="Discount percent" type="number" min={0} max={100} step="0.01" className="h-8 w-24 text-right" value={h.discount_pct} onChange={(e) => setH({ ...h, discount_pct: e.target.value })} disabled={!canEdit} /></dd></div>
          <div className="flex justify-between"><dt className="text-ink-3">Discount</dt><dd className="tabular-nums">− {money(t.discount, currency)}</dd></div>
          <div className="flex justify-between"><dt className="text-ink-3">GST</dt><dd className="tabular-nums">{money(t.tax, currency)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums" data-testid="quote-total">{money(t.total, currency)}</dd></div>
        </dl>
      </div>

      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          {canEdit && (confirmDel
            ? <><Button variant="danger" onClick={del}>Confirm delete</Button><Button variant="ghost" onClick={() => setConfirmDel(false)}>Cancel</Button></>
            : <Button variant="outline" className="text-critical" onClick={() => setConfirmDel(true)}><Trash2 className="size-3.5" />Delete</Button>)}
        </div>
        <div className="flex gap-2">
          <Link href={`/print/quotes/${quote.id}`} target="_blank" className="inline-flex h-8 items-center gap-1.5 rounded-ctl border border-line px-3 text-[13px] font-medium hover:bg-hover"><Printer className="size-3.5" />Print / PDF</Link>
          {canEdit && <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save quote'}</Button>}
        </div>
      </div>
    </div>
  );
}
