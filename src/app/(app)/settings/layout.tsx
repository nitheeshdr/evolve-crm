import { Settings } from 'lucide-react';
import { requireCrm, isAdmin } from '@/lib/crm/context';
import { PageHeader } from '@/components/ui';
import { SettingsTabs } from './SettingsTabs';

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const crm = await requireCrm();
  return (
    <>
      <PageHeader icon={Settings} title="Settings" subtitle={`${crm.org.name} · you are ${crm.role}`} />
      <SettingsTabs admin={isAdmin(crm)} />
      {children}
    </>
  );
}
