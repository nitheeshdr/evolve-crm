import { requireCrm } from '@/lib/crm/context';
import { extensionsFor } from '@/lib/evolve';
import { Sidebar } from '@/components/shell/Sidebar';
import { CommandPalette } from '@/components/shell/CommandPalette';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ws = await requireCrm();
  const addonPages = (await extensionsFor(ws, (t) => t === 'page')).map((e) => ({ label: e.title, href: `/x/${e.slug}` }));
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <Sidebar org={ws.org} orgs={ws.orgs} user={{ name: ws.user.name, email: ws.user.email }} addonPages={addonPages} />
      <CommandPalette extraPages={addonPages} />
      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 md:py-12">{children}</div>
      </main>
    </div>
  );
}
