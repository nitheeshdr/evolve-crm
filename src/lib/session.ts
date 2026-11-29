import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from './auth';
import { ensureTenant } from './tenancy';
import type { TenantRef } from './db';

export const getSession = cache(async () => getAuth().api.getSession({ headers: await headers() }));

export async function requireUser() {
  const s = await getSession();
  if (!s) redirect('/login');
  return s;
}

export type Workspace = {
  user: { id: string; name: string; email: string; image?: string | null };
  org: { id: string; name: string; slug: string };
  orgs: { id: string; name: string; slug: string }[];
  tenant: TenantRef;
};

/**
 * Resolve the current workspace from the server session only. The organisation must be
 * one the user is a member of (listOrganizations returns only memberships), so a
 * tampered activeOrganizationId can never select another org's tenant.
 */
export const requireWorkspace = cache(async (): Promise<Workspace> => {
  const s = await requireUser();
  const orgs = await getAuth().api.listOrganizations({ headers: await headers() });
  if (!orgs.length) redirect('/onboarding');
  const org = orgs.find((o) => o.id === s.session.activeOrganizationId) ?? orgs[0];
  const tenant = await ensureTenant(org.id, org.name);
  return {
    user: { id: s.user.id, name: s.user.name, email: s.user.email, image: s.user.image },
    org: { id: org.id, name: org.name, slug: org.slug },
    orgs: orgs.map((o) => ({ id: o.id, name: o.name, slug: o.slug })),
    tenant,
  };
});
