import { EntityListPage, type SearchParams } from '@/components/crm/EntityListPage';

export const metadata = { title: 'Products' };

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <EntityListPage entity="products" searchParams={searchParams} subtitle="Catalogue used in quotes" />;
}
