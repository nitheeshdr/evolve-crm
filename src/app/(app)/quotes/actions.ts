'use server';

import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';
import { requireCrm } from '@/lib/crm/context';
import { CrmError } from '@/lib/crm/data';
import { createQuote, deleteQuote, saveQuote } from '@/lib/crm/quotes';

type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<R<T>> {
  try {
    const data = await fn();
    revalidatePath('/quotes', 'layout');
    return { ok: true, data };
  } catch (e) {
    if (e instanceof CrmError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? 'Invalid input' };
    console.error('quote action failed', e);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

export async function createQuoteAction(input: unknown) { return run(async () => createQuote(await requireCrm(), input)); }
export async function saveQuoteAction(input: unknown) { return run(async () => saveQuote(await requireCrm(), input)); }
export async function deleteQuoteAction(id: string) { return run(async () => deleteQuote(await requireCrm(), String(id))); }
