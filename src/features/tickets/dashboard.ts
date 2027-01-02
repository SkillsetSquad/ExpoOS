import 'server-only';
import { z } from 'zod';
import { missing } from '@/features/attendees/common';
import { escapePattern } from '@/features/companies/normalize';
import { workspaceSnapshot } from '@/features/workspace/data';
import { input } from '@/features/workspace/validation';
import { attendeeScope, requireTicketPermission, ticketAccess, type TicketContext } from './access';
import type { TicketDashboard } from './api';
import { announceStock, queueStockAlerts } from './alerts';
import { availability } from './availability';
import {
  activeHolds,
  capacityTransaction,
  lockCapacity,
  placeChecker,
  registrationCount,
  usesStock
} from './capacity';
import { changeWaitlist, movements, releaseRetained, waitlistRows } from './capacity-operations';
import { catalogueOperation, ticketForm } from './catalogue';
import { mutateCredential } from './credentials';
import { confirmReservation, releaseReservation, reserve } from './holds';
import { decideTicket, exchangeTicket, issueTicket, voidTicket } from './issue';
import { capacityView } from './settings';
import { offerFreedPlaces } from './waitlist';

function name(person: { firstName: string; lastName: string }) {
  return [person.firstName, person.lastName].filter(Boolean).join(' ');
}

const order = [{ createdAt: 'desc' }, { id: 'desc' }] as const;

async function dashboard(ctx: TicketContext): Promise<TicketDashboard> {
  const { tx, event, canConfigure, canIssue } = ctx;
  const now = new Date();
  const registered = await registrationCount(tx, event.id);
  const eventId = event.id;
  const categories = await tx.ticketCategory.findMany({
    where: { eventId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, position: true }
  });
  const types = await tx.ticketType.findMany({
    where: { eventId, ...(!canConfigure ? { control: { notIn: ['ARCHIVED', 'DRAFT'] } } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      _count: {
        select: {
          issuances: { where: usesStock },
          holds: { where: activeHolds(now) }
        }
      },
      credentials: {
        where: {
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          ...(!canConfigure ? { id: { in: [] } } : !canIssue ? { attendeeId: null } : {})
        },
        select: {
          id: true,
          expiresAt: true,
          attendee: { select: { firstName: true, lastName: true } }
        }
      }
    }
  });
  const kept = await tx.ticketIssuance.groupBy({
    by: ['ticketId'],
    where: { eventId, holdsStock: true },
    _count: { _all: true }
  });
  const full = placeChecker(tx, event, now);
  const tickets: TicketDashboard['tickets'] = [];
  // One at a time: a transaction runs its queries on a single connection.
  for (const { _count: count, ...type } of types)
    tickets.push({
      ...ticketForm(type, event.timezone),
      id: type.id,
      revision: type.revision,
      archived: type.control === 'ARCHIVED',
      issued: count.issuances - (kept.find((row) => row.ticketId === type.id)?._count._all ?? 0),
      held: count.holds,
      salesStartAt: type.salesStart?.toISOString() ?? null,
      salesEndAt: type.salesEnd?.toISOString() ?? null,
      ...availability(event, type, count.issuances + count.holds, await full(type), now),
      credentials: type.credentials.map((credential) => ({
        id: credential.id,
        attendeeName: credential.attendee ? name(credential.attendee) : null,
        expiresAt: credential.expiresAt?.toISOString() ?? null
      }))
    });
  return {
    capacity: await capacityView(tx, event, now),
    movements: canConfigure ? (await movements(tx, eventId)).items : [],
    waitlist:
      event.waitlistEnabled && (canConfigure || canIssue)
        ? (await waitlistRows(tx, eventId, { state: { in: ['WAITING', 'OFFERED'] } })).items
        : [],
    tickets,
    event: {
      id: eventId,
      slug: event.everPublished && ['PUBLISHED', 'LIVE'].includes(event.status) ? event.slug : null,
      name: event.name,
      currency: event.currency,
      timezone: event.timezone,
      capacity: event.ticketCapacity,
      expectedAttendance: event.expectedAttendance,
      registered
    },
    canConfigure,
    canIssue,
    categories
  };
}

async function people(ctx: TicketContext, query: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { tx, event } = ctx;
  const { q, attendeeId } = input(
    z.object({
      q: z.string().trim().max(160).default(''),
      attendeeId: z.string().max(40).optional()
    }),
    query
  );
  const terms = q
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ contains: escapePattern(word), mode: 'insensitive' as const }));
  const registered = { eventId: event.id, cancelledAt: null };
  const items = await tx.attendee.findMany({
    where: {
      ...attendeeScope(ctx),
      ...(attendeeId ? { id: attendeeId } : {}),
      AND: terms.map((contains) => ({
        OR: [
          { firstName: contains },
          { lastName: contains },
          ...(ctx.directory ? [{ email: contains }, { phone: contains }] : [])
        ]
      }))
    },
    take: 25,
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      firstName: true,
      lastName: true,
      _count: { select: { registrations: { where: registered } } }
    }
  });
  return {
    items: items.map(({ _count: count, ...person }) => ({
      id: person.id,
      name: name(person),
      registered: count.registrations > 0
    }))
  };
}

export function ticketList(
  userId: string,
  eventId: string,
  query: unknown,
  pageSize = 25,
  /** Name holders as captured for this event, not from the shared profile. */
  eventOnly = false
) {
  return workspaceSnapshot(async (tx) => {
    const ctx = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(ctx.canIssue);
    const { kind, page } = input(
      z.object({
        kind: z.enum(['requests', 'issuances']),
        page: z.coerce.number().int().min(1).max(100000).default(1)
      }),
      query
    );
    const where = {
      eventId,
      state:
        kind === 'issuances'
          ? { in: ['ISSUED' as const] }
          : { in: ['PENDING' as const, 'DECLINED' as const, 'STALE' as const] }
    };
    const pendingWhere = { eventId, state: 'PENDING' as const };
    const decidedWhere = { eventId, state: { in: ['DECLINED' as const, 'STALE' as const] } };
    // One at a time: a transaction runs its queries on a single connection.
    const total = await tx.ticketIssuance.count({ where });
    const pendingCount =
      kind === 'requests' ? await tx.ticketIssuance.count({ where: pendingWhere }) : 0;
    const offset = (page - 1) * pageSize;
    const select = {
      id: true,
      state: true,
      code: true,
      reason: true,
      snapshot: true,
      ticketId: true,
      registrationId: true,
      registration: { select: { snapshot: true } },
      ticket: { select: { name: true, pricing: true } },
      attendee: { select: { firstName: true, lastName: true } }
    } as const;
    const pending =
      kind === 'requests' && offset < pendingCount
        ? await tx.ticketIssuance.findMany({
            where: pendingWhere,
            orderBy: [...order],
            skip: offset,
            take: pageSize,
            select
          })
        : [];
    const remaining = pageSize - pending.length;
    const rest =
      remaining > 0
        ? await tx.ticketIssuance.findMany({
            where: kind === 'requests' ? decidedWhere : where,
            orderBy: [...order],
            skip: kind === 'requests' ? Math.max(0, offset - pendingCount) : offset,
            take: remaining,
            select
          })
        : [];
    const rows = [...pending, ...rest];
    const holder = (row: (typeof rows)[number]) => {
      if (!eventOnly) return name(row.attendee);
      const captured = row.registration?.snapshot as { firstName: string; lastName: string } | null;
      return captured ? name(captured) : null;
    };
    return {
      page,
      total,
      items: rows.map((row) =>
        kind === 'issuances'
          ? {
              id: row.id,
              ticketTypeId: row.ticketId,
              registrationId: row.registrationId,
              ticketName: (row.snapshot as { name?: string } | null)?.name ?? row.ticket.name,
              attendeeName: holder(row),
              code: row.code ?? ''
            }
          : {
              id: row.id,
              ticketTypeId: row.ticketId,
              registrationId: row.registrationId,
              ticketName: row.ticket.name,
              pricing: row.ticket.pricing,
              attendeeName: holder(row),
              status: row.state.toLowerCase(),
              reason: row.reason
            }
      )
    };
  });
}

/** The event's own settings, for callers that need no ticket data. */
export function ticketEvent(userId: string, eventId: string) {
  return workspaceSnapshot(async (tx) => (await ticketAccess(tx, userId, eventId)).event);
}

export function ticketDashboard(userId: string, eventId: string) {
  return workspaceSnapshot(async (tx) => dashboard(await ticketAccess(tx, userId, eventId)));
}

export function ticketPeople(userId: string, eventId: string, query: unknown) {
  return workspaceSnapshot(async (tx) => people(await ticketAccess(tx, userId, eventId), query));
}

const stockChanges = new Set([
  'issue',
  'decide',
  'void',
  'exchange',
  'confirm-reservation',
  'save',
  'state',
  'capacity',
  'allocation',
  'remove-allocation',
  'release-kept',
  'release-retained'
]);

/** Changes after which someone on the waitlist may be able to have a place. */
const freeingChanges = new Set([...stockChanges, 'release-reservation', 'cancel-waitlist']);

async function mutateTickets(ctx: TicketContext, operation: string, body: unknown) {
  switch (operation) {
    case 'offer-waitlist':
    case 'cancel-waitlist':
      return changeWaitlist(ctx, operation, body);
    case 'release-retained':
      return releaseRetained(ctx, body);
    case 'exchange':
      return exchangeTicket(ctx, body);
    case 'issue':
      return issueTicket(ctx, body);
    case 'decide':
      return decideTicket(ctx, body);
    case 'void':
      return voidTicket(ctx, body);
    case 'reserve':
      return reserve(ctx, body);
    case 'confirm-reservation':
      return confirmReservation(ctx, body);
    case 'release-reservation':
      return releaseReservation(ctx, body);
    case 'credential':
    case 'revoke':
      return mutateCredential(ctx, operation, body);
    case 'save':
    case 'state':
    case 'capacity':
    case 'allocation':
    case 'remove-allocation':
    case 'release-kept':
    case 'category':
    case 'remove-category':
    case 'reorder-categories':
      return catalogueOperation(ctx, operation, body);
    default:
      return missing();
  }
}

export async function updateTickets(
  userId: string,
  eventId: string,
  operation: string,
  body: unknown
) {
  const { result, offered } = await capacityTransaction(async (tx) => {
    await ticketAccess(tx, userId, eventId);
    await lockCapacity(tx, eventId);
    const ctx = await ticketAccess(tx, userId, eventId);
    const result = await mutateTickets(ctx, operation, body);
    let offered = 0;
    if (freeingChanges.has(operation)) {
      const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
      offered = await offerFreedPlaces(tx, event);
      if (stockChanges.has(operation)) await queueStockAlerts(tx, event);
    }
    return { result, offered };
  });
  if (stockChanges.has(operation) || offered) await announceStock(eventId, false);
  return result;
}
