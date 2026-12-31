import { redirect } from 'next/navigation';
import { readAccount } from '@/features/auth/operations';
export default async function Home() {
  redirect((await readAccount()) ? '/admin/dashboard/overview' : '/sign-in');
}
