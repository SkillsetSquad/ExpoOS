import 'server-only';
import { active, missing, type Actor } from '@/features/attendees/common';
import { activeMembership, audit, type Transaction } from '@/features/workspace/data';
import { managesWorkspace, organizationId } from '@/features/workspace/model';
import { apiPrincipal } from '@/server/api-principal';
import { OperationError } from '@/server/entrypoint-policy';

export async function ticketAccess(tx: Transaction, userId: string, eventId: string) {
  const member = await activeMembership(tx, userId);
  if (!member) return missing();
  const event = await tx.event.findFirst({ where: { id: eventId, organizationId } });
  if (!event) return missing();
  const directory = managesWorkspace(member.role);
  const canConfigure = directory || event.managerId === member.id;
  const key = apiPrincipal(userId);
  const canIssue = key
    ? key.attendees
    : directory ||
      member.grants.some((grant) => grant.eventId === eventId && grant.permission === 'ATTENDEES');
  if (!canConfigure && !canIssue) return missing();
  const eventOnly = key?.eventOnly ?? false;
  return { tx, event, directory, canConfigure, canIssue, eventOnly, actor: member.user };
}

export type TicketContext = Awaited<ReturnType<typeof ticketAccess>>;

export function requireTicketPermission(allowed: boolean) {
  if (!allowed) throw new OperationError(403);
}

export function attendeeScope(ctx: TicketContext) {
  return {
    ...active,
    ...(!ctx.directory
      ? { registrations: { some: { eventId: ctx.event.id, cancelledAt: null } } }
      : {})
  };
}

/** The person holding an active registration for this event. */
export async function registrationAttendee({ tx, event }: TicketContext, id: string) {
  const row = await tx.attendeeRegistration.findFirst({
    where: { id, eventId: event.id, cancelledAt: null, attendee: active },
    select: { attendeeId: true }
  });
  return row?.attendeeId ?? missing();
}

export function ticketAudit(
  ctx: Pick<TicketContext, 'tx' | 'event'> & { actor: Actor },
  change: string,
  targetId: string,
  targetLabel?: string
) {
  return audit(ctx.tx, {
    action: 'ticket.changed',
    actor: ctx.actor,
    eventId: ctx.event.id,
    targetId,
    targetLabel,
    details: { change }
  });
}
