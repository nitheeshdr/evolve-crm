import { headers } from 'next/headers';
import { getAuth } from '@/lib/auth';
import { isAdmin, requireCrm } from '@/lib/crm/context';
import { TeamPanel } from '../SettingsForms';

export const metadata = { title: 'Team' };

export default async function TeamPage() {
  const crm = await requireCrm();
  const invitations = isAdmin(crm)
    ? (await getAuth().api.listInvitations({ query: { organizationId: crm.org.id }, headers: await headers() }))
        .filter((i) => i.status === 'pending' && new Date(i.expiresAt).getTime() > Date.now())
    : [];
  return <TeamPanel members={crm.members} invitations={invitations} me={crm.user.id} admin={isAdmin(crm)} />;
}
