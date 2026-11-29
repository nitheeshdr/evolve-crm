import { EntityListPage, FilterPills, type SearchParams } from '@/components/crm/EntityListPage';
import { TICKET_STATUSES } from '@/lib/crm/entities';

export const metadata = { title: 'Tickets' };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return (
    <EntityListPage
      entity="tickets"
      searchParams={searchParams}
      filterBar={<FilterPills param="status" options={TICKET_STATUSES} current={typeof sp.status === 'string' ? sp.status : ''} base="/tickets" />}
    />
  );
}
