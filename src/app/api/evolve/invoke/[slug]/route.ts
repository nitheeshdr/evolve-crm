import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireCrm } from '@/lib/crm/context';
import { engine } from '@/lib/engine';

export const dynamic = 'force-dynamic';

const Body = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
  query: z.record(z.string(), z.unknown()).default({}),
  body: z.unknown().optional(),
  context: z.object({ entity: z.string().max(40).optional(), recordId: z.string().max(20).optional() }).optional(),
});

// Browser -> (session-derived tenant) -> engine -> sandbox. The add-on never chooses the tenant.
export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(slug)) return NextResponse.json({ status: 400, body: { error: 'invalid add-on' } });
  const text = await req.text();
  if (text.length > 256 * 1024) return NextResponse.json({ status: 413, body: { error: 'request too large' } });
  let parsed;
  try { parsed = Body.parse(JSON.parse(text || '{}')); } catch { return NextResponse.json({ status: 400, body: { error: 'invalid request' } }); }
  const crm = await requireCrm();
  const query = { ...parsed.query, ...(parsed.context?.recordId ? { record_id: parsed.context.recordId } : {}) };
  try {
    const out = await engine<{ status: number; body: unknown }>(`/t/${crm.tenant.tenantId}/ext/${slug}/invoke`, {
      method: 'POST', body: { method: parsed.method, query, body: parsed.body ?? null }, actor: crm.user.id,
    });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ status: 502, body: { error: (e as Error).message.includes('404') ? 'add-on is not active' : 'add-on unavailable' } });
  }
}
