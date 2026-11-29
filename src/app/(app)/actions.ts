'use server';

import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';
import { requireCrm } from '@/lib/crm/context';
import { CrmError, createRecord, deleteRecord, updateRecord } from '@/lib/crm/data';
import { isEntityKey } from '@/lib/crm/entities';
import { convertLead, moveDeal, toggleActivity } from '@/lib/crm/domain';

export type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

/** Map errors to safe user messages; never leak internals. */
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    revalidatePath('/', 'layout');
    return { ok: true, data };
  } catch (e) {
    if (e instanceof CrmError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? 'Invalid input' };
    const pg = e as { code?: string; message?: string };
    if (pg.code === '23505') return { ok: false, error: 'A record with this value already exists.' };
    if (pg.code === '23503') return { ok: false, error: 'This record is linked to other records.' };
    if (pg.code === '23502') return { ok: false, error: 'A required field is missing.' };
    if (pg.code?.startsWith('22') || pg.code === '23514') return { ok: false, error: `Invalid value: ${pg.message?.split('\n')[0]}` };
    console.error('action failed', e);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export async function saveRecord(entity: string, id: string | null, values: unknown, extras?: unknown): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    if (!isEntityKey(entity)) throw new CrmError('Unknown record type');
    const crm = await requireCrm();
    if (id) {
      await updateRecord(crm, entity, id, obj(values), obj(extras));
      return { id };
    }
    return { id: await createRecord(crm, entity, obj(values), obj(extras)) };
  });
}

export async function removeRecord(entity: string, id: string): Promise<ActionResult> {
  return run(async () => {
    if (!isEntityKey(entity)) throw new CrmError('Unknown record type');
    await deleteRecord(await requireCrm(), entity, String(id));
  });
}

export async function moveDealAction(input: unknown) {
  return run(async () => moveDeal(await requireCrm(), input));
}

export async function convertLeadAction(input: unknown) {
  return run(async () => convertLead(await requireCrm(), input));
}

export async function toggleActivityAction(input: unknown) {
  return run(async () => toggleActivity(await requireCrm(), input));
}
