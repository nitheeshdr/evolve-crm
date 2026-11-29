import { NextResponse } from 'next/server';
import { requireCrm } from '@/lib/crm/context';
import { engine } from '@/lib/engine';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: 'invalid id' }, { status: 400 });
  const crm = await requireCrm();
  try {
    // Tenant-scoped lookup: a job id from another workspace returns 404.
    return NextResponse.json(await engine(`/t/${crm.tenant.tenantId}/jobs/${id}`));
  } catch {
    return NextResponse.json({ error: 'not found' }, { status: 404 });
  }
}
