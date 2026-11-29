import { cookies } from 'next/headers';
import { isAdmin, requireCrm } from '@/lib/crm/context';
import { CURRENCIES, getSettings } from '@/lib/crm/settings';
import { parseAccent, parseTheme } from '@/lib/theme';
import { Card } from '@/components/ui';
import { AppearancePicker } from './AppearancePicker';
import { GeneralForm } from './SettingsForms';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const crm = await requireCrm();
  const [s, c] = await Promise.all([getSettings(crm), cookies()]);
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="text-[15px] font-semibold">Workspace</h2>
        <dl className="mt-3 grid grid-cols-[140px_1fr] gap-y-2 text-sm">
          <dt className="text-ink-3">Name</dt><dd>{crm.org.name}</dd>
          <dt className="text-ink-3">URL slug</dt><dd className="font-mono text-[13px]">{crm.org.slug}</dd>
          <dt className="text-ink-3">Your role</dt><dd className="capitalize">{crm.role}</dd>
          <dt className="text-ink-3">Data isolation</dt><dd>Dedicated database schema and role</dd>
        </dl>
      </Card>
      <GeneralForm currency={s.currency} sla={s.sla_hours} currencies={CURRENCIES} admin={isAdmin(crm)} />
      <Card>
        <h2 className="text-[15px] font-semibold">Appearance</h2>
        <p className="mb-4 text-sm text-ink-3">Colour scheme and accent, saved on this device.</p>
        <AppearancePicker theme={parseTheme(c.get('theme')?.value)} accent={parseAccent(c.get('accent')?.value)} />
      </Card>
    </div>
  );
}
