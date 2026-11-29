import { EntityDetail } from '@/components/crm/EntityDetail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <EntityDetail entity="deals" id={(await params).id} />;
}
