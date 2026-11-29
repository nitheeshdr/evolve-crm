import { NextResponse } from 'next/server';
import { getAuth } from '@/lib/auth';
import { headers } from 'next/headers';
import { ensureTenant } from '@/lib/tenancy';
import { withTenant } from '@/lib/db';

export const dynamic = 'force-dynamic';

// Small JSON view of the caller's workspace (used by the security test suite).
export async function GET() {
  const h = await headers();
  const auth = getAuth();
  const s = await auth.api.getSession({ headers: h });
  if (!s) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const orgs = await auth.api.listOrganizations({ headers: h });
  const org = orgs.find((o) => o.id === s.session.activeOrganizationId) ?? orgs[0];
  if (!org) return NextResponse.json({ error: 'no workspace' }, { status: 404 });
  const tenant = await ensureTenant(org.id, org.name);
  const rows = await withTenant(tenant, async (c) => (await c.query('SELECT first_name FROM contacts ORDER BY id')).rows);
  return NextResponse.json({ org: { id: org.id, name: org.name }, contacts: rows.map((r) => r.first_name) });
}
