import { env } from '@/env';
import { isAdmin, requireCrm } from '@/lib/crm/context';
import { engine } from '@/lib/engine';
import type { ExtensionVersion } from '@/lib/evolve';
import { StudioChat, type PastJob } from '@/components/evolve/StudioChat';

export const metadata = { title: 'Evolve Studio' };

export default async function StudioPage() {
  const crm = await requireCrm();
  const t = crm.tenant.tenantId;
  const [versions, past, status] = await Promise.all([
    engine<ExtensionVersion[]>(`/t/${t}/extensions/history`).catch(() => []),
    engine<PastJob[]>(`/t/${t}/jobs`).catch(() => []),
    engine<{ model: string; aiEnabled: boolean; provider?: string; redaction?: boolean }>('/status').catch(() => ({ model: 'unavailable', aiEnabled: false, provider: '', redaction: false })),
  ]);
  return (
    <StudioChat past={past.slice(0, 20)} versions={versions} canChange={env().EVOLVE_ALLOW_MEMBERS || isAdmin(crm)}
      aiEnabled={status.aiEnabled} model={status.model} provider={status.provider ?? ''} redaction={Boolean(status.redaction)} userName={crm.user.name} />
  );
}
