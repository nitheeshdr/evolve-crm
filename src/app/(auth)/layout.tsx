import { redirect } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { getSession } from '@/lib/session';

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getSession()) redirect('/dashboard');
  return (
    <main className="flex min-h-dvh items-center justify-center bg-side px-4 py-12">
      <div className="w-full max-w-[400px]">
        <div className="mb-8 flex items-center justify-center gap-2 text-lg font-semibold tracking-tight">
          <span className="flex size-8 items-center justify-center rounded-ctl bg-ink text-paper"><Sparkles className="size-4" /></span>
          Evolve CRM
        </div>
        <div className="rounded-dlg border border-line bg-raised p-7 shadow-pop">{children}</div>
        <p className="mt-6 text-center text-xs text-ink-4">Research prototype · each workspace is fully isolated</p>
      </div>
    </main>
  );
}
