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
import { activeHolds, claimTicket, lockCapacity } from './capacity';
import { requestKey } from './catalogue';
import { createIssuance } from './issue';

const expired = 'This reservation expired. Reserve a place again.';
/** Unconfirmed holds are kept this long after they lapse, so a late retry still gets an answer. */
const keepLapsedMs = 7 * 86_400_000;

function status(hold: TicketHold, now: Date) {
  if (hold.confirmedAt) return 'confirmed';
  if (hold.releasedAt) return 'released';
  return hold.expiresAt > now ? 'reserved' : 'expired';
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
  }
) {
  const now = new Date();
  await lockCapacity(tx, eventId);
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
  await tx.ticketHold.deleteMany({
    where: {
      eventId,
      confirmedAt: null,
      expiresAt: { lt: new Date(now.getTime() - keepLapsedMs) }
    }
  });
  return tx.ticketHold.create({
    data: {
      ...data,
      eventId,
      expiresAt: new Date(now.getTime() + event.holdMinutes * 60_000)
    }
  });
}

export async function releaseHold(tx: Transaction, hold: TicketHold) {
  if (hold.confirmedAt) conflict('This reservation is already confirmed.');
  if (hold.releasedAt) return hold;
  return tx.ticketHold.update({ where: { id: hold.id }, data: { releasedAt: new Date() } });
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
  }
) {
  const now = new Date();
  if (status(hold, now) !== 'reserved') conflict(expired);
  const { eventId } = hold;
  await lockCapacity(tx, eventId);
  const occupied = await tx.ticketIssuance.findFirst({
    where: { eventId, attendeeId: attendee.id, state: { in: ['PENDING', 'ISSUED'] } }
  });
  if (occupied)
    conflict('This attendee already has an active ticket or approval request for the event.');
  // Stop counting the hold first, so the ticket takes exactly the place it set aside.
  await tx.ticketHold.update({ where: { id: hold.id }, data: { confirmedAt: now } });
  const ticket = await tx.ticketType.findUniqueOrThrow({ where: { id: hold.ticketId } });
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
    ...data,
    requestId: 'hold-' + hold.id,
    registration
  });
  await tx.ticketHold.update({ where: { id: hold.id }, data: { issuanceId: issued.id } });
  await ticketAudit({ tx, actor, event }, 'Issued reserved ticket', issued.id, ticket.name);
  return issued;
}

async function findHold({ tx, event }: TicketContext, id: string) {
  const hold = await tx.ticketHold.findFirst({ where: { id, eventId: event.id } });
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
  return view(await releaseHold(ctx.tx, await findHold(ctx, id)), new Date());
}

const confirmation = z.object({
  id: recordId,
  registrationId: recordId.optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  email: z.string().optional(),
  complimentary: z.boolean().default(false),
  paymentReference: z.string().trim().min(1).max(160).optional()
});
const details = fields.pick({ firstName: true, lastName: true, email: true });

export async function confirmReservation(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { tx, event, actor } = ctx;
  const { id, registrationId, complimentary, paymentReference, ...rest } = input(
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
    saved
  });
  return { id: issued.id, status: 'issued', code: issued.code };
}

export function reservationList(userId: string, eventId: string, query: unknown) {
  return workspaceSnapshot(async (tx) => {
    const ctx = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(ctx.canIssue);
    const args = input(z.object({ page }), query);
    const now = new Date();
    const where: Prisma.TicketHoldWhereInput = { eventId, ...activeHolds(now) };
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
