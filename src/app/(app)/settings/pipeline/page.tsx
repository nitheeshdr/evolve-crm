import { isAdmin, requireCrm } from '@/lib/crm/context';
import { listStages } from '@/lib/crm/settings';
import { PipelineEditor } from '../SettingsForms';

export const metadata = { title: 'Pipeline' };

export default async function PipelinePage() {
  const crm = await requireCrm();
  return <PipelineEditor stages={await listStages(crm)} admin={isAdmin(crm)} />;
}
