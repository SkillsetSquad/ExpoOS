import 'server-only';
import {
  createInvitation,
  deliveryState,
  invitationStatus,
  manageInvitation,
  pendingInvitation
} from '@/features/workspace/invitations';
import { changeMembership } from '@/features/workspace/members';
import { organizationId } from '@/features/workspace/model';
import { emailAddress, input } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { list, revision, sample, str, type Group } from '../define';

const grantSelect = { select: { eventId: true, permission: true } } as const;
const grantsNote = 'permission is SALES, CHECK_IN or ATTENDEES.';
const adminNote = 'A key can manage Staff only. Owners and admins are managed in the dashboard.';

async function members() {
  const rows = await getPrisma().membership.findMany({
    where: { organizationId, removedAt: null },
    orderBy: [{ role: 'asc' }, { user: { name: 'asc' } }],
    include: { user: { select: { name: true, email: true } }, grants: grantSelect }
  });
  return rows.map(({ id, user, role, revision, grants }) => ({
    id,
    name: user.name,
    email: user.email,
    role,
    revision,
    grants
  }));
}

async function invitations(email?: string) {
  const rows = await getPrisma().invitation.findMany({
    where: { organizationId, ...(email ? { email, ...pendingInvitation } : {}) },
    include: { grants: grantSelect },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 100
  });
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    status: invitationStatus(row),
    delivery: deliveryState(row),
    expiresAt: row.expiresAt.toISOString(),
    grants: row.grants
  }));
}

const grantExample = [{ eventId: sample.event, permission: 'SALES' }];
const memberExample = {
  id: sample.member,
  name: 'Priya Shah',
  email: 'priya@example.com',
  role: 'STAFF',
  revision: 0,
  grants: grantExample
};
const invitationExample = {
  id: sample.invitation,
  email: 'new@example.com',
  role: 'STAFF',
  status: 'pending',
  delivery: 'sent',
  expiresAt: sample.time,
  grants: grantExample
};

export const teamGroup: Group = {
  id: 'team',
  title: 'Team',
  description: 'Members, their event access and invitations.',
  resource: 'team',
  operations: [
    {
      id: 'list-members',
      title: 'List team members',
      method: 'GET',
      path: '/team/members',
      access: 'read',
      summary: 'Returns active members. Use their IDs for owners, managers and salespeople.',
      response: { items: [memberExample] },
      run: async () => ({ items: await members() })
    },
    {
      id: 'update-member',
      title: 'Update a member’s event access',
      method: 'PATCH',
      path: '/team/members/{memberId}',
      access: 'write',
      summary: 'Replaces the event permissions of a staff member.',
      notes: [adminNote, grantsNote],
      body: [revision, list('grants', 'Objects of eventId and permission.', true)],
      example: { body: { revision: 0, grants: grantExample } },
      response: { saved: true },
      run: async ({ userId, params, body }) => {
        const { revision, grants } = body as { revision: number; grants: unknown };
        await changeMembership(userId, params.memberId, revision, { role: 'STAFF', grants });
        return { saved: true };
      }
    },
    {
      id: 'remove-member',
      title: 'Remove a member',
      method: 'DELETE',
      path: '/team/members/{memberId}',
      access: 'write',
      summary: 'Ends a staff member’s access. Their history stays.',
      notes: [adminNote],
      query: [revision],
      example: { query: { revision: '0' } },
      response: { removed: true },
      run: async ({ userId, params, query }) => {
        await changeMembership(userId, params.memberId, Number(query.revision));
        return { removed: true };
      }
    },
    {
      id: 'list-invitations',
      title: 'List invitations',
      method: 'GET',
      path: '/team/invitations',
      access: 'read',
      summary: 'Returns the 100 newest invitations.',
      response: { items: [invitationExample] },
      run: async () => ({ items: await invitations() })
    },
    {
      id: 'create-invitation',
      title: 'Invite a team member',
      method: 'POST',
      path: '/team/invitations',
      access: 'write',
      status: 201,
      summary: 'Emails a staff invitation that expires in seven days.',
      notes: [adminNote, grantsNote],
      body: [
        str('email', 'Who to invite.', true),
        list('grants', 'Objects of eventId and permission. Defaults to none.')
      ],
      example: { body: { email: 'new@example.com', grants: grantExample } },
      response: invitationExample,
      errors: [
        [409, 'Already on the team or already invited.'],
        [429, 'Five invitations an hour per address.']
      ],
      run: async ({ userId, body }) => {
        const { email, grants = [] } = body as { email: unknown; grants?: unknown };
        const address = input(emailAddress, email);
        await createInvitation(userId, { email: address, grants, role: 'STAFF' });
        return (await invitations(address))[0];
      }
    },
    {
      id: 'resend-invitation',
      title: 'Resend an invitation',
      method: 'POST',
      path: '/team/invitations/{invitationId}/resend',
      access: 'write',
      summary: 'Sends a new link. The previous one stops working.',
      response: { delivery: 'SENT' },
      run: ({ userId, params }) => manageInvitation(userId, params.invitationId, 'resend')
    },
    {
      id: 'revoke-invitation',
      title: 'Revoke an invitation',
      method: 'POST',
      path: '/team/invitations/{invitationId}/revoke',
      access: 'write',
      summary: 'Cancels a pending invitation.',
      response: { revoked: true },
      run: ({ userId, params }) => manageInvitation(userId, params.invitationId, 'revoke')
    }
  ]
};
