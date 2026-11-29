import { EntityListPage, type SearchParams } from '@/components/crm/EntityListPage';

export const metadata = { title: 'Companies' };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <EntityListPage entity="companies" searchParams={searchParams} />;
}
