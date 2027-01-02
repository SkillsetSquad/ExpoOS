import 'server-only';
import { z } from 'zod';
import type { Attendee, HoldSource, Prisma, TicketHold } from '@prisma/expoos-client';
import {
  active,
  conflict,
  emailKey,
  fields,
  invalid,
  missing,
  page,
  type Actor
} from '@/features/attendees/common';
import {
  heldForms,
  pinForms,
  saveHeldForms,
  validateHeldForms,
  versionAnswers
} from '@/features/forms/pins';
import type { VersionAnswers } from '@/features/forms/definition';
import { submittedAttendee } from '@/features/attendees/registrations';
import { workspaceSnapshot, type Transaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import {
  registrationAttendee,
  requireTicketPermission,
  ticketAccess,
  ticketAudit,
  type TicketContext
} from './access';
import {
  activeHolds,
  capacityNow,
  claimTicket,
  footprint,
  holdFootprintMatches,
  lockCapacity
} from './capacity';
import { requestKey } from './catalogue';
import { createIssuance } from './issue';

const expired = 'This reservation expired. Reserve a place again.';

function status(hold: TicketHold, now: Date) {
  if (hold.confirmedAt) return 'confirmed';
  if (hold.releasedAt) return 'released';
  return !hold.expiredAt && hold.expiresAt > now ? 'reserved' : 'expired';
}

const view = (hold: TicketHold, now: Date) => ({
  id: hold.id,
  ticketTypeId: hold.ticketId,
  status: status(hold, now),
  expiresAt: hold.expiresAt.toISOString()
});

/** Sets one place aside. Repeating a requestId returns the same reservation. */
export async function createHold(
  tx: Transaction,
  eventId: string,
  data: {
    ticketId: string;
    requestId: string;
    source: HoldSource;
    clientKey?: string | null;
    durationMinutes?: number;
  }
) {
  await lockCapacity(tx, eventId);
  const now = await capacityNow(tx);
  const prior = await tx.ticketHold.findUnique({
    where: { eventId_requestId: { eventId, requestId: data.requestId } }
  });
  if (prior) {
    if (prior.ticketId !== data.ticketId || prior.source !== data.source)
      conflict('This request ID was already used.');
    if (['released', 'expired'].includes(status(prior, now))) conflict(expired);
    return prior;
  }
  const ticket =
    (await tx.ticketType.findFirst({ where: { id: data.ticketId, eventId } })) ?? missing();
  // Approval requests reserve nothing, so there is no place to set aside.
  if (ticket.approvalRequired) conflict('Tickets that need approval cannot be reserved.');
  const { event, state } = await claimTicket(tx, eventId, ticket, { now });
  if (state.status !== 'AVAILABLE') conflict(state.reason + '.');
  const { durationMinutes, ...fields } = data;
  const hold = await tx.ticketHold.create({
    data: {
      ...fields,
      eventId,
      footprint: footprint(event, ticket),
      createdAt: now,
      expiresAt: new Date(now.getTime() + (durationMinutes ?? event.holdMinutes) * 60_000)
    }
  });
  await pinForms(tx, hold);
  return hold;
}

export async function releaseHold(tx: Transaction, hold: TicketHold) {
  await lockCapacity(tx, hold.eventId);
  const now = await capacityNow(tx);
  const current = await tx.ticketHold.findUniqueOrThrow({ where: { id: hold.id } });
  if (current.confirmedAt) conflict('This reservation is already confirmed.');
  if (current.releasedAt || current.expiredAt) return current;
  return tx.ticketHold.update({
    where: { id: current.id },
    data: current.expiresAt <= now ? { expiredAt: now } : { releasedAt: now }
  });
}

/**
 * Turns a running hold into the holder's ticket. Sales being paused since does not cancel it,
 * but an archived ticket type or a finished event does.
 */
export async function confirmHold(
  tx: Transaction,
  actor: Actor,
  hold: TicketHold,
  attendee: Attendee,
  data: {
    complimentary: boolean;
    paymentReference?: string;
    saved?: Parameters<typeof createIssuance>[5]['saved'];
    source?: string;
    answers?: VersionAnswers[];
  }
) {
  const { eventId } = hold;
  const lockedEvent = await lockCapacity(tx, eventId);
  const now = await capacityNow(tx);
  hold = await tx.ticketHold.findUniqueOrThrow({ where: { id: hold.id } });
  if (status(hold, now) !== 'reserved') conflict(expired);
  const { answers, ...details } = data;
  const validated = await validateHeldForms(tx, hold, answers);
  const offer =
    hold.source === 'WAITLIST'
      ? await tx.waitlistEntry.findFirst({
          where: { eventId, offerHoldId: hold.id, state: 'OFFERED', emailKey: attendee.emailKey }
        })
      : null;
  if (hold.source === 'WAITLIST' && !offer) conflict('This waitlist offer is no longer available.');
  const occupied = await tx.ticketIssuance.findFirst({
    where: { eventId, attendeeId: attendee.id, state: { in: ['PENDING', 'ISSUED'] } }
  });
  if (occupied)
    conflict('This attendee already has an active ticket or approval request for the event.');
  // Stop counting the hold first, so the ticket takes exactly the place it set aside.
  await tx.ticketHold.update({ where: { id: hold.id }, data: { confirmedAt: now } });
  const ticket = await tx.ticketType.findUniqueOrThrow({ where: { id: hold.ticketId } });
  if (!holdFootprintMatches(hold.footprint, footprint(lockedEvent, ticket)))
    conflict('The ticket or event dates changed. Reserve a place again.');
  const registration = await tx.attendeeRegistration.findFirst({
    where: { eventId, attendeeId: attendee.id, cancelledAt: null },
    select: { id: true }
  });
  const { event, state, taken, full } = await claimTicket(tx, eventId, ticket, {
    now,
    registrationId: registration?.id
  });
  if (state.status === 'ARCHIVED') conflict(state.reason + '.');
  if (event.status === 'COMPLETED' || event.status === 'CANCELLED')
    conflict('Sales window closed.');
  if (taken >= ticket.inventory) conflict('Ticket inventory exhausted.');
  if (full) conflict(full + '.');
  const issued = await createIssuance(tx, actor, event, ticket, attendee, {
    ...details,
    requestId: 'hold-' + hold.id,
    registration
  });
  await saveHeldForms(tx, actor, eventId, issued.registrationId!, validated);
  await tx.ticketHold.update({ where: { id: hold.id }, data: { issuanceId: issued.id } });
  if (offer)
    await tx.waitlistEntry.update({
      where: { id: offer.id },
      data: { state: 'CLAIMED', tokenDigest: null, revision: { increment: 1 } }
    });
  await ticketAudit({ tx, actor, event }, 'Issued reserved ticket', issued.id, ticket.name);
  return issued;
}

async function findHold({ tx, event }: TicketContext, id: string) {
  const hold = await tx.ticketHold.findFirst({ where: { id, eventId: event.id, source: 'API' } });
  return hold ?? missing();
}

export async function reserve(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const data = input(z.object({ ticketId: recordId, requestId: requestKey }), body);
  return view(await createHold(ctx.tx, ctx.event.id, { ...data, source: 'API' }), new Date());
}

export async function releaseReservation(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { id } = input(z.object({ id: recordId }), body);
  await lockCapacity(ctx.tx, ctx.event.id);
  const hold = await releaseHold(ctx.tx, await findHold(ctx, id));
  return { ...view(hold, await capacityNow(ctx.tx)), status: 'released' };
}

export function reservationForms(userId: string, eventId: string, id: string) {
  return workspaceSnapshot(async (tx) => {
    const ctx = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(ctx.canIssue);
    const hold = await findHold(ctx, input(recordId, id));
    if (status(hold, await capacityNow(tx)) !== 'reserved') conflict(expired);
    return { items: await heldForms(tx, hold) };
  });
}

const confirmation = z.object({
  id: recordId,
  registrationId: recordId.optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  email: z.string().optional(),
  complimentary: z.boolean().default(false),
  answers: versionAnswers.optional(),
  paymentReference: z.string().trim().min(1).max(160).optional()
});
const details = fields.pick({ firstName: true, lastName: true, email: true });

export async function confirmReservation(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { tx, event, actor } = ctx;
  const { id, registrationId, complimentary, paymentReference, answers, ...rest } = input(
    confirmation,
    body
  );
  const person = registrationId ? null : input(details, { ...rest, lastName: rest.lastName ?? '' });
  await lockCapacity(tx, event.id);
  const hold = await findHold(ctx, id);
  if (hold.confirmedAt) {
    const issued = hold.issuanceId
      ? await tx.ticketIssuance.findUnique({
          where: { id: hold.issuanceId },
          include: { attendee: { select: { emailKey: true } } }
        })
      : null;
    const samePerson = person
      ? issued?.attendee.emailKey === emailKey(person.email)
      : issued?.registrationId === registrationId;
    if (!issued || !samePerson) conflict('This reservation was already confirmed.');
    return { id: issued.id, status: 'issued', code: issued.code };
  }
  const ticket = await tx.ticketType.findUniqueOrThrow({ where: { id: hold.ticketId } });
  if (ticket.pricing === 'PAID' && !complimentary && !paymentReference)
    invalid('Send paymentReference for a paid ticket, or confirm it as complimentary.');
  let attendee: Attendee;
  let saved: Parameters<typeof createIssuance>[5]['saved'];
  if (registrationId) {
    const attendeeId = await registrationAttendee(ctx, registrationId);
    attendee = await tx.attendee.findFirstOrThrow({ where: { ...active, id: attendeeId } });
  } else {
    ({ attendee, saved } = await submittedAttendee(tx, actor, person!, 'Ticket'));
  }
  const issued = await confirmHold(tx, actor, hold, attendee, {
    complimentary,
    paymentReference: ticket.pricing === 'PAID' && !complimentary ? paymentReference : undefined,
    saved,
    answers
  });
  return { id: issued.id, status: 'issued', code: issued.code };
}

export function reservationList(userId: string, eventId: string, query: unknown) {
  return workspaceSnapshot(async (tx) => {
    const ctx = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(ctx.canIssue);
    const args = input(z.object({ page }), query);
    const now = new Date();
    const where: Prisma.TicketHoldWhereInput = { eventId, source: 'API', ...activeHolds(now) };
    const total = await tx.ticketHold.count({ where });
    const rows = await tx.ticketHold.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (args.page - 1) * 25,
      take: 25
    });
    return { page: args.page, total, items: rows.map((row) => view(row, now)) };
  });
}

/** All calls share the event lock. The caller's transaction owns rollback of the entire batch. */
export async function reserveGroup(
  tx: Transaction,
  eventId: string,
  requestId: string,
  lines: { itemKey: string; ticketId: string }[],
  replace: string[] = []
) {
  await lockCapacity(tx, eventId);
  if (
    !lines.length ||
    lines.length > 50 ||
    new Set(lines.map((line) => line.itemKey)).size !== lines.length ||
    new Set(replace).size !== replace.length ||
    replace.length > 50
  )
    invalid('Choose distinct reservation items.');
  const key = { eventId, operation: 'reserve-group', requestId };
  const fingerprint = JSON.stringify({ lines, replace: replace.toSorted() });
  const receipt = await tx.capacityReceipt.findUnique({
    where: { eventId_operation_requestId: key }
  });
  if (receipt) {
    if (receipt.input !== fingerprint) conflict('This request ID was already used.');
    return receipt.result as { holdIds: string[] };
  }
  const now = await capacityNow(tx);
  const previous = await tx.ticketHold.findMany({
    where: { eventId, id: { in: replace }, source: 'PUBLIC', ...activeHolds(now) }
  });
  if (previous.length !== replace.length) conflict(expired);
  // Only call with source hold IDs resolved from the authorized checkout.
  for (const hold of previous) await releaseHold(tx, hold);
  const holdIds: string[] = [];
  for (const [index, line] of lines.entries()) {
    const hold = await createHold(tx, eventId, {
      source: 'PUBLIC',
      ticketId: line.ticketId,
      requestId: `group-${requestId}-${index}`
    });
    holdIds.push(hold.id);
  }
  const result = { holdIds };
  await tx.capacityReceipt.create({ data: { ...key, input: fingerprint, result } });
  return result;
}
