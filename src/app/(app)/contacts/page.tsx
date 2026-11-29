import { EntityListPage, type SearchParams } from '@/components/crm/EntityListPage';

export const metadata = { title: 'Contacts' };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <EntityListPage entity="contacts" searchParams={searchParams} />;
}
