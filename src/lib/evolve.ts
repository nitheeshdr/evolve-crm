import 'server-only';
import { cache } from 'react';
import { engine } from '@/lib/engine';
import type { Crm } from '@/lib/crm/context';

export type ActiveExtension = { slug: string; version: number; title: string; description: string | null; target: string; frontend_compiled: string };
export type ExtensionVersion = {
  id: string; slug: string; version: number; title: string; description: string | null; target: string; status: 'active' | 'inactive';
  prompt: string | null; migration_sql: string; backend_code: string; frontend_code: string; tests: unknown; created_by: string | null; created_at: string;
};

/** Active add-ons for the caller's tenant (one engine call per request). */
export const activeExtensions = cache(async (tenantId: string): Promise<ActiveExtension[]> => {
  try {
    return await engine<ActiveExtension[]>(`/t/${tenantId}/extensions`);
  } catch (e) {
    console.error('extensions unavailable', (e as Error).message);
    return []; // fail closed: the core CRM keeps working without add-ons
  }
});

export async function extensionsFor(crm: Crm, filter: (target: string) => boolean) {
  return (await activeExtensions(crm.tenant.tenantId)).filter((e) => filter(e.target));
}

export async function replacementFor(crm: Crm, module: string) {
  return (await extensionsFor(crm, (t) => t === `replace:${module}`))[0] ?? null;
}
