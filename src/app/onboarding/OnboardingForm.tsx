'use client';

import { useActionState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import { createWorkspace } from './actions';

export function OnboardingForm() {
  const [state, action, pending] = useActionState(createWorkspace, undefined);
  return (
    <form action={action} className="space-y-4">
      <Field label="Workspace name" hint="Usually your company name. You can change it later.">
        <Input name="name" required minLength={2} maxLength={80} placeholder="Acme Traders" autoFocus />
      </Field>
      {state?.error && <p role="alert" className="rounded-ctl bg-critical-wash px-3 py-2 text-sm text-critical">{state.error}</p>}
      <Button type="submit" disabled={pending} className="h-9 w-full">
        {pending ? 'Setting up your isolated workspace…' : 'Create workspace'}
      </Button>
    </form>
  );
}
