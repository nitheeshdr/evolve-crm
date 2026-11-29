import { notFound } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { requireCrm } from '@/lib/crm/context';
import { extensionsFor } from '@/lib/evolve';
import { ExtensionFrame } from '@/components/evolve/ExtensionFrame';
import { PageHeader } from '@/components/ui';

export default async function AddonPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const crm = await requireCrm();
  const ext = (await extensionsFor(crm, (t) => t === 'page')).find((e) => e.slug === slug);
  if (!ext) notFound();
  return (
    <>
      <PageHeader icon={Sparkles} title={ext.title} subtitle={ext.description ?? undefined} />
      <ExtensionFrame key={`${ext.slug}@${ext.version}`} slug={ext.slug} compiled={ext.frontend_compiled} title={ext.title} minHeight={320} />
    </>
  );
}
