import 'server-only';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { orgTenant } from '@/shared/db/schema';
import { db, type TenantRef } from './db';
import { engine } from './engine';

type EngineTenant = { id: string; schema: string; role: string };

/** Map an organisation to its isolated tenant, provisioning it on first use (idempotent). */
export async function ensureTenant(orgId: string, orgName: string): Promise<TenantRef> {
  const d = drizzle(db());
  const [found] = await d.select().from(orgTenant).where(eq(orgTenant.orgId, orgId));
  if (found) return { tenantId: found.tenantId, schemaName: found.schemaName, dbRole: found.dbRole };
  const t = await engine<EngineTenant>('/tenants', { method: 'POST', body: { externalId: orgId, name: orgName } });
  await d.insert(orgTenant).values({ orgId, tenantId: t.id, schemaName: t.schema, dbRole: t.role }).onConflictDoNothing();
  return { tenantId: t.id, schemaName: t.schema, dbRole: t.role };
}
