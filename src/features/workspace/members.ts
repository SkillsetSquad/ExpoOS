import 'server-only';

import { revokeApiKeysCreatedBy } from '@/features/api/keys';
import { OperationError } from '@/server/entrypoint-policy';
import {
  allEventIds,
  audit,
  auditMany,
  grantEventIds,
  replaceGrants,
  requireManager,
  revokeDeliveryOwnership,
  validateGrants,
  workspaceTransaction
} from './data';
import { pendingInvitation, revokeInvitations } from './invitations';
import { canManageRole, organizationId, type Grant } from './model';
import { input, roleSchema } from './validation';

function grantKey(grant: Grant) {
  return grant.eventId + ':' + grant.permission;
}

/** Events that gained or lost a grant. */
function changedEventIds(before: Grant[], after: Grant[]) {
  const had = new Set(before.map(grantKey));
  const has = new Set(after.map(grantKey));
  return grantEventIds([
    ...before.filter((grant) => !has.has(grantKey(grant))),
    ...after.filter((grant) => !had.has(grantKey(grant)))
  ]);
}

/** Changes a member's access, or removes the member when no body is given. */
export function changeMembership(userId: string, id: string, revision: number, body?: unknown) {
  const change = body === undefined ? undefined : input(roleSchema, body);
  return workspaceTransaction(async (tx) => {
    const manager = await requireManager(tx, userId);
    const member = await tx.membership.findFirst({
      where: { id, organizationId, removedAt: null },
      include: {
        user: { select: { name: true } },
        grants: {
          select: { eventId: true, permission: true },
          orderBy: [{ eventId: 'asc' }, { permission: 'asc' }]
        }
      }
    });
    if (!member) throw new OperationError(404);
    if (
      !canManageRole(manager.role, member.role) ||
      (change && !canManageRole(manager.role, change.role))
    )
      throw new OperationError(403);
    if (member.revision !== revision) {
      throw new OperationError(
        409,
        'Team access changed. Reload the current access before editing.'
      );
    }
    const grants = change ? await validateGrants(tx, change.grants) : [];
    const changed = changedEventIds(member.grants, grants);
    if (change && member.role === change.role && !changed.length) return;
    await tx.membership.update({
      where: { id },
      data: {
        ...(change ? { role: change.role } : { removedAt: new Date() }),
        revision: { increment: 1 }
      }
    });
    if (!change) {
      await revokeDeliveryOwnership(tx, id);
      const cleared = await tx.event.updateManyAndReturn({
        where: { organizationId, managerId: id },
        data: { managerId: null, revision: { increment: 1 } },
        select: { id: true, name: true }
      });
      if (cleared.length)
        await auditMany(
          tx,
          cleared.map((event) => ({
            action: 'event.updated',
            actor: manager.user,
            eventId: event.id,
            targetId: event.id,
            targetLabel: event.name,
            details: { before: { manager: member.user.name }, after: { manager: null } }
          }))
        );
    }
    await replaceGrants(tx, id, grants);
    const adminAccessChanged = (member.role === 'ADMIN') !== (change?.role === 'ADMIN');
    await audit(tx, {
      action: change ? 'membership.updated' : 'membership.removed',
      actor: manager.user,
      targetId: id,
      targetLabel: member.user.name,
      affectedEventIds: adminAccessChanged ? await allEventIds(tx) : changed,
      details: {
        before: { role: member.role, grants: member.grants },
        after: change ? { role: change.role, grants } : { removed: true }
      }
    });
    // Someone who is no longer an admin must not keep a way to add people.
    if (member.role === 'ADMIN' && change?.role !== 'ADMIN') {
      const sent = await tx.invitation.findMany({
        where: {
          organizationId,
          ...pendingInvitation,
          OR: [{ invitedById: member.userId }, { lastIssuedById: member.userId }]
        },
        select: { id: true, email: true }
      });
      await revokeInvitations(tx, sent, manager.user);
      await revokeApiKeysCreatedBy(tx, member.userId, manager.user);
    }
  });
}
