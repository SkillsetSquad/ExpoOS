import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Event, TicketType } from '@prisma/expoos-client';
import { conflict, missing } from '@/features/attendees/common';
import type { Transaction } from '@/features/workspace/data';
import { OperationError } from '@/server/entrypoint-policy';
import { capacityNow, lockCapacity } from './capacity';
import { createHold, releaseHold } from './holds';
import { checkoutEmailReady, openToVisitors } from './public';

const offerMinutes = 15;

export function offerToken(holdId: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('BETTER_AUTH_SECRET is required for waitlist offers.');
  return createHmac('sha256', secret)
    .update('expoos/waitlist-offer/' + holdId)
    .digest('base64url');
}

function tokenDigest(token: string) {
  return createHash('sha256').update(token).digest();
}

function eligible(event: Event, ticket: TicketType) {
  return (
    event.waitlistEnabled &&
    event.everPublished &&
    ['PUBLISHED', 'LIVE'].includes(event.status) &&
    ticket.visibility === 'PUBLIC' &&
    ticket.waitlistEligible &&
    ticket.control === 'OPEN' &&
    openToVisitors(event, ticket)
  );
}

/** Identity comes exclusively from an event-scoped verification service. */
export async function joinWaitlist(
  tx: Transaction,
  principal: { eventId: string; emailKey: string },
  ticketId: string
) {
  const event = await lockCapacity(tx, principal.eventId);
  const ticket = await tx.ticketType.findFirst({ where: { eventId: event.id, id: ticketId } });
  if (!ticket || !eligible(event, ticket)) return missing();
  const where = { eventId: event.id, ticketId, emailKey: principal.emailKey };
  return (
    (await tx.waitlistEntry.findFirst({
      where: { ...where, state: { in: ['WAITING', 'OFFERED'] } }
    })) ?? tx.waitlistEntry.create({ data: { ...where, joinedAt: await capacityNow(tx) } })
  );
}

/** Someone with a ticket or an approval request for the event cannot take another place. */
export async function holdsTicket(tx: Transaction, eventId: string, emailKey: string) {
  const count = await tx.ticketIssuance.count({
    where: {
      eventId,
      state: { in: ['PENDING', 'ISSUED'] },
      attendee: { emailKey, mergedIntoId: null }
    }
  });
  return count > 0;
}

/** Offers a place to the first person waiting for this ticket, dropping those who have one. */
export async function offerWaitlist(tx: Transaction, event: Event, ticketId: string) {
  const ticket = await tx.ticketType.findFirst({ where: { id: ticketId, eventId: event.id } });
  if (!ticket || !eligible(event, ticket) || !(await checkoutEmailReady(tx))) return null;
  const next = () =>
    tx.waitlistEntry.findFirst({
      where: { eventId: event.id, ticketId, state: 'WAITING' },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }]
    });
  let entry = await next();
  while (entry && (await holdsTicket(tx, event.id, entry.emailKey))) {
    await tx.waitlistEntry.update({
      where: { id: entry.id },
      data: { state: 'CANCELLED', revision: { increment: 1 } }
    });
    entry = await next();
  }
  if (!entry) return null;
  let hold;
  try {
    hold = await createHold(tx, event.id, {
      ticketId,
      requestId: 'waitlist-' + entry.id,
      source: 'WAITLIST',
      durationMinutes: offerMinutes
    });
  } catch (error) {
    if (error instanceof OperationError && error.status === 409) return null;
    throw error;
  }
  const updated = await tx.waitlistEntry.update({
    where: { id: entry.id },
    data: {
      state: 'OFFERED',
      offeredAt: hold.createdAt,
      offerHoldId: hold.id,
      tokenDigest: tokenDigest(offerToken(hold.id)).toString('hex'),
      revision: { increment: 1 }
    }
  });
  await tx.capacityJob.create({
    data: { eventId: event.id, kind: 'WAITLIST_MAIL', payload: { entryId: entry.id } }
  });
  return updated;
}

/** The most offers one transaction makes, so a long queue cannot hold the event's lock. */
const offerBatch = 25;

/**
 * Offers every free place, oldest entry first. Call it under the event lock, in the transaction
 * that frees the places, so nobody can buy them ahead of the queue.
 */
export async function offerFreedPlaces(tx: Transaction, event: Event) {
  if (!event.waitlistEnabled) return 0;
  const full: string[] = [];
  let offered = 0;
  while (offered < offerBatch) {
    const first = await tx.waitlistEntry.findFirst({
      where: { eventId: event.id, state: 'WAITING', ticketId: { notIn: full } },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: { ticketId: true }
    });
    if (!first) break;
    if (await offerWaitlist(tx, event, first.ticketId)) offered++;
    else full.push(first.ticketId);
  }
  return offered;
}

export async function cancelWaitlist(
  tx: Transaction,
  eventId: string,
  id: string,
  revision: number
) {
  await lockCapacity(tx, eventId);
  const entry = await tx.waitlistEntry.findFirst({
    where: { id, eventId },
    include: { offerHold: true }
  });
  if (!entry) return missing();
  if (entry.state === 'CANCELLED') return entry;
  if (entry.revision !== revision || !['WAITING', 'OFFERED'].includes(entry.state))
    conflict('This waitlist entry changed. Reload it before cancelling.');
  const hold = entry.offerHold ? await releaseHold(tx, entry.offerHold) : null;
  return tx.waitlistEntry.update({
    where: { id },
    data: {
      state: hold?.expiredAt ? 'EXPIRED' : 'CANCELLED',
      tokenDigest: null,
      revision: { increment: 1 }
    }
  });
}

/** Step 05 links this hold to checkout while retaining the same event lock and deadline. */
export async function waitlistAdmission(
  tx: Transaction,
  principal: { eventId: string; emailKey: string },
  id: string,
  token: string
) {
  await lockCapacity(tx, principal.eventId);
  const now = await capacityNow(tx);
  const entry = await tx.waitlistEntry.findFirst({
    where: { id, eventId: principal.eventId, emailKey: principal.emailKey, state: 'OFFERED' },
    include: { offerHold: true }
  });
  const hold = entry?.offerHold;
  if (
    !hold ||
    !entry.tokenDigest ||
    hold.expiredAt ||
    hold.releasedAt ||
    hold.confirmedAt ||
    hold.expiresAt <= now ||
    !timingSafeEqual(tokenDigest(token), Buffer.from(entry.tokenDigest, 'hex'))
  )
    return conflict('This waitlist offer is no longer available.');
  return hold;
}
