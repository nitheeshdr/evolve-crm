import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { authDb } from '@/lib/db';
import { requireWorkspace, type Workspace } from '@/lib/session';

export type Role = 'owner' | 'admin' | 'member';
export type Member = { id: string; memberId: string; name: string; email: string; role: Role };
export type Crm = Workspace & { role: Role; members: Member[] };

function normRole(r: string): Role {
  const roles = String(r || '').split(',').map((x) => x.trim());
  if (roles.includes('owner')) return 'owner';
  if (roles.includes('admin')) return 'admin';
  return 'member';
}

/** Workspace + caller's role + member directory. Every CRM page/action starts here. */
export const requireCrm = cache(async (): Promise<Crm> => {
  const ws = await requireWorkspace();
  const r = await authDb().query(
    `SELECT u.id, m.id AS member_id, u.name, u.email, m.role FROM member m JOIN "user" u ON u.id = m."userId"
      WHERE m."organizationId" = $1 ORDER BY u.name`, [ws.org.id]);
  const members: Member[] = r.rows.map((x) => ({ id: x.id, memberId: x.member_id, name: x.name, email: x.email, role: normRole(x.role) }));
  const me = members.find((m) => m.id === ws.user.id);
  if (!me) redirect('/onboarding');
  return { ...ws, role: me.role, members };
});

export const isAdmin = (c: Crm) => c.role === 'owner' || c.role === 'admin';

/** Members may edit records they own or that have no owner; admins may edit everything. */
export const canEdit = (c: Crm, ownerId: string | null | undefined) => isAdmin(c) || !ownerId || ownerId === c.user.id;
/** Members may delete only their own records; admins may delete everything. */
export const canDelete = (c: Crm, ownerId: string | null | undefined) => isAdmin(c) || (!!ownerId && ownerId === c.user.id);
