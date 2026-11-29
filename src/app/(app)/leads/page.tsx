import { EntityListPage, FilterPills, type SearchParams } from '@/components/crm/EntityListPage';
import { LeadConvertButton } from '@/components/crm/LeadConvert';
import { LEAD_STATUSES } from '@/lib/crm/entities';

export const metadata = { title: 'Leads' };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return (
    <EntityListPage
      entity="leads"
      searchParams={searchParams}
      filterBar={<FilterPills param="status" options={LEAD_STATUSES} current={typeof sp.status === 'string' ? sp.status : ''} base="/leads" />}
      rowActions={(row) => row.status !== 'converted'
        ? <LeadConvertButton id={row.id} name={String(row.name)} company={(row.company_name as string) ?? null} />
        : null}
    />
  );
}
