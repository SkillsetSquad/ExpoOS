import { redirect } from 'next/navigation';
import { emailVerificationDisabled } from '@/features/auth/config';
import { readAccount } from '@/features/auth/operations';
import ProfileViewPage from '@/features/profile/components/profile-view-page';

export const metadata = { title: 'Account security' };

export default async function Account() {
  const account = await readAccount();
  if (!account) redirect('/sign-in');
  return (
    <ProfileViewPage
      email={account.email}
      emailVerified={account.emailVerified}
      twoFactorEnabled={account.twoFactorEnabled}
      showEmailVerification={!emailVerificationDisabled()}
    />
  );
}
