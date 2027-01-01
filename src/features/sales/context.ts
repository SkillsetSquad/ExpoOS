import 'server-only';
import { z } from 'zod';
import { requireCompanyEventAccess } from '@/features/companies/access';
import { audit, type Transaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { apiPrincipal } from '@/server/api-principal';
import { OperationError } from '@/server/entrypoint-policy';

export async function salesContext(tx: Transaction, userId: string, eventId: string) {
  const { member, manager, event } = await requireCompanyEventAccess(tx, userId, eventId);
  const actor = member.user;
  const key = apiPrincipal(userId);
  return {
    tx,
    userId,
    eventId,
    member,
    manager,
    actor,
    currency: event.currency,
    /** Confirming or releasing a package: owners, admins and keys that may write sponsorship. */
    settles: manager && (key?.agreements ?? true)
  };
}
export type Context = Awaited<ReturnType<typeof salesContext>>;
export function invalid(message: string): never {
  throw new OperationError(400, message);
}
export function conflict(): never {
  throw new OperationError(409, 'Details changed. Reload before trying again.');
}
export function requireAdmin({ manager }: Context) {
  if (!manager) throw new OperationError(403);
}
export const idQuery = z.object({ id: recordId });
export const versioned = idQuery.extend({ revision: z.int().nonnegative() });
export const label = z.string().trim().min(1).max(160);
export async function findDeal({ tx, eventId }: Context, query: unknown) {
  const { id } = input(idQuery, query);
  const deal = await tx.salesDeal.findFirst({
    where: { eventId, id },
    include: {
      stage: true,
      proposal: { include: { assignment: { select: { cancelledAt: true } } } },
      followUps: { where: { endedAt: null } }
    }
  });
  if (!deal) throw new OperationError(404);
  return deal;
}
export async function logChange(
  { tx, actor, eventId }: Context,
  deal: { id: string; name: string },
  text: string,
  extra?: { requestId: string; interactionId: string }
) {
  await tx.salesActivity.create({
    data: { author: actor.name, authorId: actor.id, dealId: deal.id, text, ...extra }
  });
  await audit(tx, {
    actor,
    eventId,
    targetId: deal.id,
    targetLabel: deal.name,
    action: 'sales.deal'
  });
}
export function peopleWhere({ eventId, member }: Context) {
  return {
    organizationId: member.organizationId,
    removedAt: null,
    user: { disabled: false },
    // Owners and admins sell on every event without a grant, as their access does.
    OR: [
      { role: { in: ['OWNER' as const, 'ADMIN' as const] } },
      { grants: { some: { eventId, permission: 'SALES' as const } } }
    ]
  };
}
