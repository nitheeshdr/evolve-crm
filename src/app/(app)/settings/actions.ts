'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z, ZodError } from 'zod';
import { getAuth } from '@/lib/auth';
import { env } from '@/env';
import { isAdmin, requireCrm } from '@/lib/crm/context';
import { CrmError, createRecord } from '@/lib/crm/data';
import { saveGeneral, saveStages } from '@/lib/crm/settings';

type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<R<T>> {
  try {
    const data = await fn();
    revalidatePath('/', 'layout');
    return { ok: true, data };
  } catch (e) {
    if (e instanceof CrmError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? 'Invalid input' };
    const msg = (e as { body?: { message?: string } })?.body?.message; // Better Auth APIError
    if (msg) return { ok: false, error: msg };
    console.error('settings action failed', e);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

async function admin() {
  const crm = await requireCrm();
  if (!isAdmin(crm)) throw new CrmError('Only workspace admins can do this');
  return crm;
}

export async function saveGeneralAction(input: unknown) { return run(async () => saveGeneral(await requireCrm(), input)); }
export async function saveStagesAction(input: unknown) { return run(async () => saveStages(await requireCrm(), input)); }

// ---------- Team (Better Auth enforces org permissions; we also check admin) ----------
const Role = z.enum(['admin', 'member']);

export async function inviteAction(input: unknown) {
  return run(async () => {
    const crm = await admin();
    const { email, role } = z.object({ email: z.email().max(254), role: Role }).parse(input);
    const inv = await getAuth().api.createInvitation({ body: { email: email.toLowerCase(), role, organizationId: crm.org.id }, headers: await headers() });
    return { id: inv?.id, url: `${env().APP_URL}/invite/${inv?.id}` };
  });
}

export async function cancelInviteAction(invitationId: string) {
  return run(async () => {
    await admin();
    await getAuth().api.cancelInvitation({ body: { invitationId: z.string().max(64).parse(invitationId) }, headers: await headers() });
  });
}

export async function changeRoleAction(input: unknown) {
  return run(async () => {
    const crm = await admin();
    const { memberId, role } = z.object({ memberId: z.string().max(64), role: Role }).parse(input);
    const target = crm.members.find((m) => m.memberId === memberId);
    if (!target) throw new CrmError('Member not found');
    if (target.role === 'owner') throw new CrmError("The owner's role cannot be changed");
    await getAuth().api.updateMemberRole({ body: { memberId, role, organizationId: crm.org.id }, headers: await headers() });
  });
}

export async function removeMemberAction(memberId: string) {
  return run(async () => {
    const crm = await admin();
    const target = crm.members.find((m) => m.memberId === memberId);
    if (!target) throw new CrmError('Member not found');
    if (target.role === 'owner') throw new CrmError('The owner cannot be removed');
    await getAuth().api.removeMember({ body: { memberIdOrEmail: memberId, organizationId: crm.org.id }, headers: await headers() });
  });
}

// ---------- CSV import ----------
const IMPORTABLE = ['contacts', 'companies', 'leads', 'products'] as const;

export async function importAction(entity: string, rows: unknown) {
  return run(async () => {
    const crm = await requireCrm();
    const key = z.enum(IMPORTABLE).parse(entity);
    const max = env().IMPORT_MAX_ROWS;
    const list = z.array(z.record(z.string(), z.string().max(4000))).max(max, `At most ${max} rows per import`).parse(rows);
    let created = 0;
    const errors: string[] = [];
    for (const [i, row] of list.entries()) {
      try {
        // Only registry fields are used; owner always set server-side to the importer.
        const { owner_id: _ignored, ...values } = row; // eslint-disable-line @typescript-eslint/no-unused-vars
        await createRecord(crm, key, values);
        created++;
      } catch (e) {
        if (errors.length < 20) errors.push(`Row ${i + 2}: ${e instanceof CrmError ? e.message : 'invalid row'}`);
      }
    }
    return { created, failed: list.length - created, errors };
  });
}
