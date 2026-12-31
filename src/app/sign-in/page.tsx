import { redirect } from 'next/navigation';
import { AdminSignIn } from '@/features/auth/components/admin-auth';
import { needsFirstOwner } from '@/features/auth/owner-signup';

export default async function SignInPage() {
  if (await needsFirstOwner()) redirect('/sign-up');
  return <AdminSignIn />;
}
