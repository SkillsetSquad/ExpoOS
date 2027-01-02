import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { AdminAuthShell } from '@/features/auth/components/auth-shell';
import { verificationRequired } from '@/features/email/data';
import { readAccount } from '@/features/auth/operations';
import { InviteView, type InviteMode } from '@/features/workspace/components/invite-view';
import {
  inviteCookieName,
  invitationStatus,
  readInvitation
} from '@/features/workspace/invitations';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer'
};

type Invite = NonNullable<Awaited<ReturnType<typeof readInvitation>>>;
type Account = Awaited<ReturnType<typeof readAccount>>;

/** What this visitor can do with this invitation. */
function inviteMode(invite: Invite, user: Account, required: boolean): InviteMode {
  const status = invitationStatus(invite);
  if (status === 'expired' || status === 'revoked') return status;
  if (status === 'accepted') return user?.id === invite.acceptedById ? status : 'open';
  if (!user) return 'sign-in';
  if (user.email.trim().toLowerCase() !== invite.email) return 'switch';
  return !required || user.emailVerified ? 'accept' : 'verify';
}

export default async function InvitationPage() {
  const invite = await readInvitation((await cookies()).get(inviteCookieName)?.value);
  const user = invite ? await readAccount() : null;
  const mode = invite ? inviteMode(invite, user, await verificationRequired()) : 'open';
  return (
    <AdminAuthShell title='Team invitation'>
      <InviteView
        mode={mode}
        email={invite && invitationStatus(invite) === 'pending' ? invite.email : undefined}
        organization={invite?.organization.name}
      />
    </AdminAuthShell>
  );
}
