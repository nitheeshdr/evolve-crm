// Shared (client + server) quote arithmetic. Discount applies before tax; tax per line.
export type Line = { quantity: number; unit_price: number; tax_rate: number };
export type Totals = { subtotal: number; discount: number; taxable: number; tax: number; total: number };
const round2 = (n: number) => Math.round(n * 100) / 100;

export function quoteTotals(items: Line[], discountPct: number): Totals {
  const subtotal = items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
  const f = 1 - discountPct / 100;
  const tax = items.reduce((a, i) => a + i.quantity * i.unit_price * f * (i.tax_rate / 100), 0);
  const discount = subtotal - subtotal * f;
  return { subtotal: round2(subtotal), discount: round2(discount), taxable: round2(subtotal - discount), tax: round2(tax), total: round2(subtotal - discount + tax) };
}
