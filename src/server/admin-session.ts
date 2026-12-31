import 'server-only';
import { redirect } from 'next/navigation';
import { readAccount } from '@/features/auth/operations';
export async function requireAccount() {
  const user = await readAccount();
  if (!user) redirect('/sign-in');
  return {
    user: {
      fullName: user.name,
      username: user.email,
      emailAddresses: [{ emailAddress: user.email }]
    }
  };
}
