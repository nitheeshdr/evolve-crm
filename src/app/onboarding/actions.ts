'use server';

import { randomBytes } from 'node:crypto';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getAuth } from '@/lib/auth';
import { ensureTenant } from '@/lib/tenancy';

const Input = z.object({ name: z.string().trim().min(2, 'Name is too short').max(80, 'Name is too long') });

function slugify(name: string) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'workspace';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

export async function createWorkspace(_: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  const parsed = Input.safeParse({ name: form.get('name') });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const h = await headers();
  const auth = getAuth();
  if (!(await auth.api.getSession({ headers: h }))) redirect('/login');

  try {
    const org = await auth.api.createOrganization({ body: { name: parsed.data.name, slug: slugify(parsed.data.name) }, headers: h });
    if (!org) return { error: 'Could not create workspace.' };
    await ensureTenant(org.id, org.name); // idempotent; the org hook already provisions
    await auth.api.setActiveOrganization({ body: { organizationId: org.id }, headers: h });
  } catch (e) {
    console.error('createWorkspace', e);
    return { error: 'Could not create workspace. Please try again.' };
  }
  redirect('/dashboard');
}
