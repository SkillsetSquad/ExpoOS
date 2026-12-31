import { PageShell } from '@/components/layout/page-shell';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { Team } from '@/features/workspace/components/team';
import {
  deliveryState,
  invitationStatus,
  pendingInvitation
} from '@/features/workspace/invitations';
import { organizationId } from '@/features/workspace/model';
import { getPrisma } from '@/server/db/prisma';

export const metadata = { title: 'Team' };

const closedShown = 50;
const invitationFields = {
  id: true,
  email: true,
  role: true,
  delivery: true,
  createdAt: true,
  attemptedAt: true,
  acceptedAt: true,
  revokedAt: true,
  expiresAt: true,
  grants: { select: { eventId: true, permission: true } }
} as const;

export default async function TeamPage() {
  const access = await requireWorkspaceManager();
  const db = getPrisma();
  const [members, pending, closed] = await Promise.all([
    db.membership.findMany({
      where: { organizationId, removedAt: null },
      orderBy: [{ role: 'asc' }, { user: { name: 'asc' } }],
      include: {
        user: { select: { name: true, email: true } },
        grants: { select: { eventId: true, permission: true } }
      }
    }),
    db.invitation.findMany({
      where: { organizationId, ...pendingInvitation },
      select: invitationFields
    }),
    // Closed invitations grow without limit, so only the recent ones are listed.
    db.invitation.findMany({
      where: {
        organizationId,
        OR: [{ acceptedAt: { not: null } }, { revokedAt: { not: null } }]
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: closedShown + 1,
      select: invitationFields
    })
  ]);
  const invitations = [...pending, ...closed.slice(0, closedShown)].toSorted(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id)
  );
  const dateFormat = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeZone: access.member.organization.timezone
  });
  return (
    <PageShell title='Team'>
      <Team
        viewer={access.member.role}
        events={access.events}
        members={members.map((member) => ({
          id: member.id,
          ...member.user,
          role: member.role,
          revision: member.revision,
          grants: member.grants
        }))}
        invitations={invitations.map((invite) => ({
          id: invite.id,
          email: invite.email,
          role: invite.role,
          status: invitationStatus(invite),
          delivery: deliveryState(invite),
          expires: dateFormat.format(invite.expiresAt),
          grants: invite.grants
        }))}
        olderHidden={closed.length > closedShown}
      />
    </PageShell>
  );
}
