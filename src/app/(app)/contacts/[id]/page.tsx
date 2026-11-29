import { EntityDetail } from '@/components/crm/EntityDetail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <EntityDetail entity="contacts" id={(await params).id} />;
}
