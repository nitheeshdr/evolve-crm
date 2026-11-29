import 'server-only';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { companies, contacts, deals, products, quoteItems, quotes } from '@/shared/db/schema';
import { canDelete, canEdit, type Crm } from './context';
import { CrmError, txOrm, writeAudit } from './data';
import { quoteTotals as totals } from './quote-math';

const Id = z.string().regex(/^\d{1,18}$/);
export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'rejected'] as const;
type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export type QuoteItem = { id?: string; product_id: string | null; description: string; quantity: number; unit_price: number; tax_rate: number };

const contactName = sql<string | null>`${contacts.firstName} || COALESCE(' ' || ${contacts.lastName}, '')`;

export async function listQuotes(crm: Crm, status?: string) {
  const st = status && (QUOTE_STATUSES as readonly string[]).includes(status) ? (status as QuoteStatus) : null;
  return txOrm(crm, async (d) => {
    const rows = await d.select({
      id: quotes.id, number: quotes.number, title: quotes.title, status: quotes.status, valid_until: quotes.validUntil,
      discount_pct: quotes.discountPct, owner_id: quotes.ownerId, created_at: quotes.createdAt,
      contact: contactName, company: companies.name,
      total: sql<number>`COALESCE((SELECT sum(${quoteItems.quantity} * ${quoteItems.unitPrice} * (1 - ${quotes.discountPct}/100) * (1 + ${quoteItems.taxRate}/100))
                          FROM ${quoteItems} WHERE ${quoteItems.quoteId} = ${quotes.id}), 0)::float`,
    }).from(quotes)
      .leftJoin(contacts, eq(contacts.id, quotes.contactId))
      .leftJoin(companies, eq(companies.id, quotes.companyId))
      .where(st ? eq(quotes.status, st) : undefined)
      .orderBy(desc(quotes.createdAt)).limit(500);
    return rows.map((r) => ({ ...r, id: String(r.id) }));
  });
}

export async function getQuote(crm: Crm, id: string) {
  if (!Id.safeParse(id).success) return null;
  return txOrm(crm, async (d) => {
    const [q] = await d.select({
      quote: quotes, contact: contactName, contact_email: contacts.email,
      company: companies.name, company_address: companies.address, deal: deals.title,
    }).from(quotes)
      .leftJoin(contacts, eq(contacts.id, quotes.contactId))
      .leftJoin(companies, eq(companies.id, quotes.companyId))
      .leftJoin(deals, eq(deals.id, quotes.dealId))
      .where(eq(quotes.id, Number(id)));
    if (!q) return null;
    const items: QuoteItem[] = (await d.select().from(quoteItems).where(eq(quoteItems.quoteId, Number(id))).orderBy(asc(quoteItems.position), asc(quoteItems.id)))
      .map((i) => ({ id: String(i.id), product_id: i.productId == null ? null : String(i.productId), description: i.description, quantity: i.quantity, unit_price: i.unitPrice, tax_rate: i.taxRate }));
    const prods = (await d.select().from(products).where(eq(products.active, true)).orderBy(asc(products.name)).limit(500))
      .map((p) => ({ id: String(p.id), name: p.name, sku: p.sku, price: p.price, tax_rate: p.taxRate, unit: p.unit }));
    const Q = q.quote;
    // Snake-case view model for the UI (kept stable for existing components).
    const quote = {
      id: String(Q.id), number: Q.number, title: Q.title, status: Q.status, valid_until: Q.validUntil, discount_pct: Q.discountPct,
      notes: Q.notes, owner_id: Q.ownerId, created_at: Q.createdAt,
      contact_id: Q.contactId == null ? null : String(Q.contactId), company_id: Q.companyId == null ? null : String(Q.companyId),
      deal_id: Q.dealId == null ? null : String(Q.dealId),
      contact: q.contact, contact_email: q.contact_email, company: q.company, company_address: q.company_address, deal: q.deal,
    };
    return { quote, items, products: prods, totals: totals(items, Q.discountPct) };
  });
}

const optId = z.preprocess((v) => (v === '' || v === undefined ? null : v), Id.nullable()).transform((v) => (v == null ? null : Number(v)));
const Header = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  contact_id: optId.default(null),
  company_id: optId.default(null),
  deal_id: optId.default(null),
  valid_until: z.preprocess((v) => (v === '' ? null : v), z.iso.date().nullable()).default(null),
  discount_pct: z.coerce.number().min(0).max(100).default(0),
  notes: z.preprocess((v) => (v === '' ? null : v), z.string().max(4000).nullable()).default(null),
});

export async function createQuote(crm: Crm, input: unknown) {
  const h = Header.parse(input);
  return txOrm(crm, async (d, c) => {
    const [{ n }] = await d.select({ n: count() }).from(quotes);
    let number = `Q-${new Date().getFullYear()}-${String(n + 1).padStart(4, '0')}`;
    if ((await d.select({ id: quotes.id }).from(quotes).where(eq(quotes.number, number))).length) number = `${number}-${Date.now().toString(36)}`;
    const [row] = await d.insert(quotes).values({
      number, title: h.title, contactId: h.contact_id, companyId: h.company_id, dealId: h.deal_id,
      validUntil: h.valid_until, discountPct: h.discount_pct, notes: h.notes, ownerId: crm.user.id,
    }).returning({ id: quotes.id });
    const id = String(row.id);
    await writeAudit(c, crm, 'create', 'quotes', id, { number });
    return id;
  });
}

const Item = z.object({
  product_id: optId,
  description: z.string().trim().min(1, 'Every line needs a description').max(500),
  quantity: z.coerce.number().positive().max(1e7),
  unit_price: z.coerce.number().min(0).max(1e12),
  tax_rate: z.coerce.number().min(0).max(100),
});
const SaveInput = z.object({ id: Id, header: Header, status: z.enum(QUOTE_STATUSES), items: z.array(Item).max(200) });

/** Save header + replace all line items atomically. */
export async function saveQuote(crm: Crm, input: unknown) {
  const { id, header: h, status, items } = SaveInput.parse(input);
  const qid = Number(id);
  return txOrm(crm, async (d, c) => {
    const [prev] = await d.select({ ownerId: quotes.ownerId }).from(quotes).where(eq(quotes.id, qid)).for('update');
    if (!prev) throw new CrmError('Quote not found');
    if (!canEdit(crm, prev.ownerId)) throw new CrmError('You can only edit quotes you own');
    await d.update(quotes).set({
      title: h.title, contactId: h.contact_id, companyId: h.company_id, dealId: h.deal_id, validUntil: h.valid_until,
      discountPct: h.discount_pct, notes: h.notes, status, updatedAt: new Date(),
    }).where(eq(quotes.id, qid));
    await d.delete(quoteItems).where(eq(quoteItems.quoteId, qid));
    if (items.length) {
      await d.insert(quoteItems).values(items.map((it, i) => ({
        quoteId: qid, productId: it.product_id, description: it.description, quantity: it.quantity, unitPrice: it.unit_price, taxRate: it.tax_rate, position: i,
      })));
    }
    await writeAudit(c, crm, 'update', 'quotes', id, { status, items: items.length, total: totals(items, h.discount_pct).total });
  });
}

export async function deleteQuote(crm: Crm, id: string) {
  Id.parse(id);
  return txOrm(crm, async (d, c) => {
    const [prev] = await d.select({ ownerId: quotes.ownerId }).from(quotes).where(eq(quotes.id, Number(id)));
    if (!prev) throw new CrmError('Quote not found');
    if (!canDelete(crm, prev.ownerId)) throw new CrmError('You can only delete quotes you own');
    await d.delete(quotes).where(and(eq(quotes.id, Number(id))));
    await writeAudit(c, crm, 'delete', 'quotes', id);
  });
}
