import { requireUser } from '@/lib/session';
import { OnboardingForm } from './OnboardingForm';

export const metadata = { title: 'Create workspace' };

export default async function OnboardingPage() {
  const s = await requireUser();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-12">
      <div className="w-full max-w-[440px] rounded-dlg border border-line bg-raised p-7 shadow-pop">
        <p className="text-sm text-ink-3">Hi {s.user.name.split(' ')[0]} 👋</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight">Create your workspace</h1>
        <p className="mt-1 mb-6 text-sm text-ink-3">
          Your workspace gets its own isolated database. Features you build with AI apply only to it.
        </p>
        <OnboardingForm />
      </div>
    </main>
  );
}
