import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/expoos-client';
import { conflict, missing } from '@/features/attendees/common';
import { workspaceSnapshot, type Transaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { requireTicketPermission, ticketAccess, ticketAudit, type TicketContext } from './access';
import type { CapacityMovement } from './api';
import { releaseKept } from './capacity';
import { cancelWaitlist, holdsTicket, offerWaitlist } from './waitlist';

const pageSize = 20;
const cursor = z
  .string()
  .regex(/^[0-9]{1,18}$/)
  .optional();
const instant = z.iso.datetime({ offset: true }).optional();

const registrationReasons = [
  'REGISTER',
  'RETAIN',
  'RELEASE_RETAINED',
  'CANCEL',
  'BASELINE_REGISTRATION'
];
const stockReasons = ['TICKET_STOCK', 'BASELINE_TICKET'];
const reservationReasons = ['RESERVE', 'CONSUME', 'RELEASE', 'EXPIRE', 'BASELINE_HOLD'];
const scopes = {
  Reservation: reservationReasons,
  Registration: registrationReasons,
  'Ticket stock': stockReasons
} as const;

const movementQuery = z.object({
  cursor,
  scope: z.enum(['Reservation', 'Registration', 'Ticket stock']).optional(),
  reason: z.enum([...reservationReasons, ...registrationReasons, ...stockReasons]).optional(),
  from: instant,
  to: instant
});
const waitlistQuery = z.object({
  cursor: recordId.optional(),
  ticketTypeId: recordId.optional(),
  status: z.enum(['WAITING', 'OFFERED', 'CLAIMED', 'EXPIRED', 'CANCELLED']).optional()
});

export async function movements(
  tx: Transaction,
  eventId: string,
  { cursor: after, scope, reason, from, to }: z.infer<typeof movementQuery> = {}
) {
  const rows = await tx.inventoryMovement.findMany({
    where: {
      eventId,
      id: after ? { lt: BigInt(after) } : undefined,
      reason: reason ? { equals: reason } : undefined,
      AND: scope ? { reason: { in: [...scopes[scope]] } } : undefined,
      createdAt: { gte: from, lte: to }
    },
    orderBy: { id: 'desc' },
    take: pageSize + 1,
    select: {
      id: true,
      reason: true,
      heldDelta: true,
      committedDelta: true,
      retainedDelta: true,
      createdAt: true
    }
  });
  const items: CapacityMovement[] = rows.slice(0, pageSize).map((row) => ({
    ...row,
    id: row.id.toString(),
    createdAt: row.createdAt.toISOString(),
    scope: stockReasons.includes(row.reason)
      ? 'Ticket stock'
      : registrationReasons.includes(row.reason)
        ? 'Registration'
        : 'Reservation'
  }));
  return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
}

export async function waitlistRows(
  tx: Transaction,
  eventId: string,
  filter: Prisma.WaitlistEntryWhereInput = {},
  after?: string
) {
  const position = after
    ? await tx.waitlistEntry.findFirst({
        where: { id: after, eventId },
        select: { id: true, joinedAt: true }
      })
    : null;
  if (after && !position) return missing();
  const rows = await tx.waitlistEntry.findMany({
    where: {
      ...filter,
      eventId,
      // Compared by value: the last entry seen may have left the filter since.
      OR: position
        ? [
            { joinedAt: { gt: position.joinedAt } },
            { joinedAt: position.joinedAt, id: { gt: position.id } }
          ]
        : undefined
    },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    take: pageSize + 1,
    select: {
      id: true,
      revision: true,
      state: true,
      joinedAt: true,
      ticket: { select: { name: true } }
    }
  });
  const items = rows.slice(0, pageSize).map(({ ticket, joinedAt, ...row }) => ({
    ...row,
    ticketName: ticket.name,
    joinedAt: joinedAt.toISOString()
  }));
  return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
}

export function capacityList(
  userId: string,
  eventId: string,
  kind: 'movements' | 'waitlist',
  query: unknown
) {
  return workspaceSnapshot(async (tx) => {
    const ctx = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(
      kind === 'movements' ? ctx.canConfigure : ctx.canConfigure || ctx.canIssue
    );
    if (kind === 'movements') return movements(tx, eventId, input(movementQuery, query));
    const { cursor: after, ticketTypeId, status } = input(waitlistQuery, query);
    return waitlistRows(tx, eventId, { ticketId: ticketTypeId, state: status }, after);
  });
}

const reason = z.string().trim().min(1).max(300);
const request = z.uuid();
export async function changeWaitlist(
  ctx: TicketContext,
  operation: 'offer-waitlist' | 'cancel-waitlist',
  body: unknown
) {
  requireTicketPermission(ctx.canConfigure || ctx.canIssue);
  const { tx, event } = ctx;
  const data = input(
    z.strictObject({ id: recordId, revision: z.int().nonnegative(), reason, requestId: request }),
    body
  );
  const key = { eventId: event.id, operation, requestId: data.requestId };
  const fingerprint = JSON.stringify(data);
  const receipt = await tx.capacityReceipt.findUnique({
    where: { eventId_operation_requestId: key }
  });
  if (receipt) {
    if (receipt.input !== fingerprint) conflict('This request ID was already used.');
    return receipt.result as { id: string; state: string };
  }
  const entry = await tx.waitlistEntry.findFirst({ where: { eventId: event.id, id: data.id } });
  if (!entry) return missing();
  if (entry.revision !== data.revision) conflict('This waitlist entry changed. Reload it first.');
  let saved;
  if (operation === 'cancel-waitlist')
    saved = await cancelWaitlist(tx, event.id, entry.id, data.revision);
  else {
    if (!event.waitlistEnabled || !event.publicCheckout) conflict('Waitlist offers are paused.');
    const first = await tx.waitlistEntry.findFirst({
      where: { eventId: event.id, ticketId: entry.ticketId, state: 'WAITING' },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: { id: true }
    });
    if (first?.id !== entry.id) conflict('Offer the place to the first waiting entry.');
    if (await holdsTicket(tx, event.id, entry.emailKey))
      conflict('This person already has a ticket. Cancel their entry.');
    saved = await offerWaitlist(tx, event, entry.ticketId);
    if (!saved) return conflict('No place can be offered now.');
  }
  const result = { id: saved.id, state: saved.state };
  await ticketAudit(
    ctx,
    (operation === 'offer-waitlist' ? 'Offered waitlist place: ' : 'Cancelled waitlist entry: ') +
      data.reason,
    saved.id
  );
  await tx.capacityReceipt.create({ data: { ...key, input: fingerprint, result } });
  return result;
}

export async function releaseRetained(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canConfigure && ctx.canIssue);
  const { tx, event } = ctx;
  const data = input(
    z.strictObject({
      registrationIds: z
        .array(recordId)
        .min(1)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length),
      reason,
      requestId: request,
      confirm: z.literal(true)
    }),
    body
  );
  const key = { eventId: event.id, operation: 'release-retained', requestId: data.requestId };
  const fingerprint = JSON.stringify({ ...data, registrationIds: data.registrationIds.toSorted() });
  const receipt = await tx.capacityReceipt.findUnique({
    where: { eventId_operation_requestId: key }
  });
  if (receipt) {
    if (receipt.input !== fingerprint) conflict('This request ID was already used.');
    return receipt.result as { released: number };
  }
  const count = await tx.attendeeRegistration.count({
    where: {
      eventId: event.id,
      id: { in: data.registrationIds },
      cancelledAt: { not: null },
      releasedAt: null
    }
  });
  if (count !== data.registrationIds.length)
    conflict('Some of those places are no longer retained.');
  const released = await releaseKept(tx, event.id, undefined, data.registrationIds);
  const result = { released };
  await ticketAudit(ctx, `Released ${released} retained places: ${data.reason}`, event.id);
  await tx.capacityReceipt.create({ data: { ...key, input: fingerprint, result } });
  return result;
}
