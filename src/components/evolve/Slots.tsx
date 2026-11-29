import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import type { Crm } from '@/lib/crm/context';
import { extensionsFor, replacementFor } from '@/lib/evolve';
import { Card } from '@/components/ui';
import { ExtensionFrame } from './ExtensionFrame';

/**
 * replace:<module> slot. If this workspace has an add-on replacing the page, render it
 * (with a link back to the original); ?core=1 shows the original core page.
 */
export async function ReplaceSlot({ crm, module, core, children }: { crm: Crm; module: string; core?: boolean; children: React.ReactNode }) {
  const ext = core ? null : await replacementFor(crm, module);
  if (!ext) return <>{children}</>;
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1"><Sparkles className="size-3.5 text-coral" />Customised for your workspace by “{ext.title}”</span>
        <Link href={`/${module}?core=1`} className="hover:underline">View original page</Link>
      </div>
      <ExtensionFrame key={`${ext.slug}@${ext.version}`} slug={ext.slug} compiled={ext.frontend_compiled} title={ext.title} minHeight={400} />
    </>
  );
}

/** record-tab:<entity> slot. */
export async function RecordTabs({ crm, entity, recordId }: { crm: Crm; entity: string; recordId: string }) {
  const exts = await extensionsFor(crm, (t) => t === `record-tab:${entity}`);
  if (!exts.length) return null;
  return (
    <>
      {exts.map((e) => (
        <Card key={e.slug} className="p-3">
          <p className="mb-2 flex items-center gap-1.5 px-1 text-[13px] font-semibold"><Sparkles className="size-3.5 text-coral" />{e.title}</p>
          <ExtensionFrame key={`${e.slug}@${e.version}`} slug={e.slug} compiled={e.frontend_compiled} title={e.title} context={{ entity, recordId }} minHeight={120} />
        </Card>
      ))}
    </>
  );
}

/** widget:dashboard slot. */
export async function DashboardWidgets({ crm }: { crm: Crm }) {
  const exts = await extensionsFor(crm, (t) => t === 'widget:dashboard');
  if (!exts.length) return null;
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      {exts.map((e) => (
        <Card key={e.slug} className="p-3">
          <p className="mb-2 flex items-center gap-1.5 px-1 text-[13px] font-semibold"><Sparkles className="size-3.5 text-coral" />{e.title}</p>
          <ExtensionFrame key={`${e.slug}@${e.version}`} slug={e.slug} compiled={e.frontend_compiled} title={e.title} minHeight={120} maxHeight={480} />
        </Card>
      ))}
    </div>
  );
}
