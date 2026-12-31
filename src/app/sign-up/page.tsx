import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AdminSignUp } from '@/features/auth/components/admin-auth';
import { AdminAuthShell } from '@/features/auth/components/auth-shell';
import { FirstOwnerForm } from '@/features/auth/components/first-owner-form';
import { needsFirstOwner } from '@/features/auth/owner-signup';
import {
  inviteCookieName,
  invitationStatus,
  readInvitation
} from '@/features/workspace/invitations';

export default async function SignupPage() {
  if (await needsFirstOwner()) {
    return (
      <AdminAuthShell title='Create your account'>
        <FirstOwnerForm />
      </AdminAuthShell>
    );
  }
  const invite = await readInvitation((await cookies()).get(inviteCookieName)?.value);
  if (!invite || invitationStatus(invite) !== 'pending') redirect('/invite');
  return <AdminSignUp invitedEmail={invite.email} />;
}
