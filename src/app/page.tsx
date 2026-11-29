import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';

export default async function Index() {
  redirect((await getSession()) ? '/dashboard' : '/login');
}
