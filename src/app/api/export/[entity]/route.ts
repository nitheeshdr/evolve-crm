import { NextResponse } from 'next/server';
import { requireCrm } from '@/lib/crm/context';
import { extraColumns, tx } from '@/lib/crm/data';
import { ENTITIES, isEntityKey } from '@/lib/crm/entities';

export const dynamic = 'force-dynamic';

const MAX_ROWS = 50000;

/** CSV cell with formula-injection protection (=, +, -, @, tab, CR prefix). */
function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(_req: Request, ctx: { params: Promise<{ entity: string }> }) {
  const { entity } = await ctx.params;
  if (!isEntityKey(entity)) return NextResponse.json({ error: 'unknown entity' }, { status: 404 });
  const crm = await requireCrm();
  const def = ENTITIES[entity];
  const csv = await tx(crm, async (c) => {
    // Column list comes only from the registry + this tenant's add-on columns (identifiers validated there).
    const cols = ['id', ...def.fields.map((f) => f.name), ...(await extraColumns(c, def.table)).map((x) => x.name), 'created_at'];
    const rows = (await c.query(`SELECT ${cols.map((x) => `"${x}"`).join(', ')} FROM "${def.table}" ORDER BY id LIMIT ${MAX_ROWS}`)).rows;
    const members = new Map(crm.members.map((m) => [m.id, m.email]));
    const lines = [cols.join(',')];
    for (const r of rows) {
      lines.push(cols.map((k) => cell(k.endsWith('owner_id') || k === 'assignee_id' ? members.get(r[k]) ?? r[k] : r[k])).join(','));
    }
    return lines.join('\r\n');
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(`﻿${csv}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${entity}-${stamp}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
