'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { env } from '@/env';
import { isAdmin, requireCrm } from '@/lib/crm/context';
import { engine } from '@/lib/engine';

type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

async function guard() {
  const crm = await requireCrm();
  if (!env().EVOLVE_ALLOW_MEMBERS && !isAdmin(crm)) throw new Error('Only workspace admins can change the product with AI.');
  return crm;
}

function err(e: unknown): R<never> {
  const m = (e as Error).message ?? '';
  const engineMsg = /^engine \d+: (.*)$/.exec(m)?.[1];
  return { ok: false, error: engineMsg ?? (m.startsWith('Only') ? m : 'The feature engine is unavailable. Please try again.') };
}

export async function requestFeatureAction(prompt: string): Promise<R<{ jobId: string }>> {
  try {
    const crm = await guard();
    const p = z.string().trim().min(5, 'Describe the feature in a few more words').max(4000).parse(prompt);
    const r = await engine<{ jobId: string }>(`/t/${crm.tenant.tenantId}/features`, { method: 'POST', body: { prompt: p }, actor: crm.user.id });
    return { ok: true, data: r };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return err(e);
  }
}

export async function extensionAction(input: unknown): Promise<R> {
  try {
    const crm = await guard();
    const { slug, op, version } = z.object({
      slug: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), op: z.enum(['deactivate', 'activate']), version: z.number().int().positive().optional(),
    }).parse(input);
    const path = op === 'deactivate' ? `/t/${crm.tenant.tenantId}/extensions/${slug}/deactivate` : `/t/${crm.tenant.tenantId}/extensions/${slug}/activate/${version}`;
    await engine(path, { method: 'POST', body: {}, actor: crm.user.id });
    revalidatePath('/', 'layout');
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}
