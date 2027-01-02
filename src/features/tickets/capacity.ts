import 'server-only';
import { Prisma, type Event, type TicketType } from '@prisma/expoos-client';
import { OperationError } from '@/server/entrypoint-policy';
import { conflict } from '@/features/attendees/common';
import { isoDate, workspaceTransaction, type Transaction } from '@/features/workspace/data';
import { availability } from './availability';
import { eventDays, overflow, placeDays, worsened, type Limits, type Place } from './ledger';

export const registrationCount = (tx: Transaction, eventId: string) =>
  tx.attendeeRegistration.count({ where: { eventId, cancelledAt: null } });

/** Tickets that use inventory: issued ones, and cancelled ones the event has not given back. */
export const usesStock = {
  OR: [{ state: 'ISSUED' }, { holdsStock: true }]
} satisfies Prisma.TicketIssuanceWhereInput;

export const activeHolds = (now: Date) =>
  ({
    confirmedAt: null,
    releasedAt: null,
    expiredAt: null,
    expiresAt: { gt: now }
  }) satisfies Prisma.TicketHoldWhereInput;

export const issuedCount = (tx: Transaction, ticketId: string) =>
  tx.ticketIssuance.count({ where: { ticketId, ...usesStock } });

export const heldCount = (tx: Transaction, ticketId: string, now: Date) =>
  tx.ticketHold.count({ where: { ticketId, ...activeHolds(now) } });

/**
 * Holds the event's row until the transaction ends. Everything that takes a place or changes a
 * limit does this before it counts, so two requests cannot both get the last one.
 */
export const lockCapacity = (tx: Transaction, eventId: string) =>
  tx.event.update({ where: { id: eventId }, data: { capacityVersion: { increment: 1 } } });

/**
 * For checkout, where many people want the same event at once. Read committed makes them queue
 * on the lock, where a serializable transaction would fail and retry.
 */
export const capacityTransaction = <T>(operation: (tx: Transaction) => Promise<T>) =>
  workspaceTransaction(operation, {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 15_000,
    timeout: 15_000,
    attempts: 3
  }).catch((error: unknown) => {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2024', 'P2028'].includes(error.code)
    )
      throw new OperationError(503, 'Capacity is busy. Retry shortly with the same request ID.');
    throw error;
  });

export async function capacityNow(tx: Transaction) {
  const [row] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp()::timestamptz(3) AS now`;
  return row.now;
}

export function footprint(event: Event, ticket: TicketType) {
  const validFrom = isoDate(ticket.validFrom);
  const validThrough = isoDate(ticket.validThrough);
  return {
    ticketId: ticket.id,
    allocationId: ticket.allocationId,
    validFrom,
    validThrough,
    days: placeDays(eventDays(event.startDate, event.endDate), validFrom, validThrough),
    units: 1
  };
}

export async function eventLimits(tx: Transaction, event: Event) {
  const overrides = await tx.eventDayCapacity.findMany({ where: { eventId: event.id } });
  const allocations = await tx.capacityAllocation.findMany({
    where: { eventId: event.id },
    orderBy: [{ position: 'asc' }, { id: 'asc' }]
  });
  const byDay = new Map(overrides.map((row) => [isoDate(row.day), row.capacity]));
  const limits: Limits = {
    total: event.ticketCapacity,
    days: eventDays(event.startDate, event.endDate).map((day) => ({
      day,
      capacity: byDay.get(day) ?? event.dailyCapacity
    })),
    allocations
  };
  return { limits, allocations, overrides: byDay };
}

type Counted = {
  hasTicket: boolean;
  allocationId: string | null;
  validFrom: string | null;
  validThrough: string | null;
  count: number;
  days?: string[] | null;
};

function places(rows: Counted[], limits: Limits, fallback: string | null): Place[] {
  const days = limits.days.map(({ day }) => day);
  return rows.map((row) => ({
    allocationId: row.hasTicket ? row.allocationId : fallback,
    days: row.days ?? placeDays(days, row.validFrom || null, row.validThrough || null),
    count: row.count
  }));
}

/**
 * Places taken by registrations and by live holds. A registration occupies what its latest ticket
 * covers, or every day of the default allocation without one.
 */
export async function takenPlaces(
  tx: Transaction,
  eventId: string,
  { limits, allocations }: Awaited<ReturnType<typeof eventLimits>>,
  now: Date,
  withoutRegistration = ''
) {
  const fallback = allocations.find((allocation) => allocation.isDefault)?.id ?? null;
  const registered = await tx.$queryRaw<Counted[]>`
    SELECT latest."ticketId" IS NOT NULL AS "hasTicket", t."allocationId",
           latest."validFrom", latest."validThrough", count(*)::int AS count
    FROM "AttendeeRegistration" r
    LEFT JOIN LATERAL (
      SELECT i."ticketId", i.snapshot->>'validFrom' AS "validFrom",
             i.snapshot->>'validThrough' AS "validThrough"
      FROM "TicketIssuance" i
      WHERE i."registrationId" = r.id AND i.state IN ('ISSUED', 'VOIDED')
      ORDER BY (i.state = 'ISSUED') DESC, i."decidedAt" DESC
      LIMIT 1
    ) latest ON true
    LEFT JOIN "TicketType" t ON t.id = latest."ticketId"
    WHERE r."eventId" = ${eventId} AND r."releasedAt" IS NULL AND r.id <> ${withoutRegistration}
    GROUP BY 1, 2, 3, 4`;
  const held = await tx.$queryRaw<Counted[]>`
    SELECT true AS "hasTicket",
           CASE WHEN h.footprint IS NULL THEN t."allocationId" ELSE h.footprint->>'allocationId' END AS "allocationId",
           to_char(t."validFrom", 'YYYY-MM-DD') AS "validFrom",
           to_char(t."validThrough", 'YYYY-MM-DD') AS "validThrough",
           CASE WHEN h.footprint IS NOT NULL THEN ARRAY(SELECT jsonb_array_elements_text(h.footprint->'days')) END AS days,
           count(*)::int AS count
    FROM "TicketHold" h JOIN "TicketType" t ON t.id = h."ticketId"
    WHERE h."eventId" = ${eventId} AND h."confirmedAt" IS NULL AND h."releasedAt" IS NULL
      AND h."expiredAt" IS NULL AND h."expiresAt" > ${now}
    GROUP BY 2, 3, 4, 5`;
  return {
    registered: places(registered, limits, fallback),
    held: places(held, limits, fallback)
  };
}

export type Entitlement = Pick<TicketType, 'allocationId' | 'validFrom' | 'validThrough'>;

/**
 * Why one more person cannot be given a place, or null if they can. Without a ticket the person
 * takes every day of the default allocation. A registration they already have is replaced.
 */
export function placeChecker(
  tx: Transaction,
  event: Event,
  now: Date,
  registrationId?: string | null
) {
  let loaded: ReturnType<typeof load> | undefined;
  async function load() {
    const context = await eventLimits(tx, event);
    const { limits } = context;
    const limited =
      limits.total !== null ||
      limits.allocations.length > 0 ||
      limits.days.some((day) => day.capacity !== null);
    if (!limited) return null;
    const all = await takenPlaces(tx, event.id, context, now);
    const others = registrationId
      ? await takenPlaces(tx, event.id, context, now, registrationId)
      : all;
    return {
      context,
      was: overflow(limits, [...all.registered, ...all.held]),
      others: [...others.registered, ...others.held]
    };
  }
  return async (ticket?: Entitlement) => {
    const state = await (loaded ??= load());
    if (!state) return null;
    const { limits, allocations } = state.context;
    const days = limits.days.map(({ day }) => day);
    const want: Place = ticket
      ? {
          allocationId: ticket.allocationId,
          days: placeDays(days, isoDate(ticket.validFrom), isoDate(ticket.validThrough)),
          count: 1
        }
      : {
          allocationId: allocations.find((allocation) => allocation.isDefault)?.id ?? null,
          days,
          count: 1
        };
    return worsened(state.was, overflow(limits, [...state.others, want]))?.full ?? null;
  };
}

type Claimant = { now?: Date; registrationId?: string | null };

/** Gives back the places and inventory kept after cancellations, for one attendee or all. */
export async function releaseKept(
  tx: Transaction,
  eventId: string,
  attendeeId?: string,
  registrationIds?: string[]
) {
  await lockCapacity(tx, eventId);
  const now = await capacityNow(tx);
  const rows = await tx.attendeeRegistration.findMany({
    where: {
      eventId,
      attendeeId,
      id: registrationIds ? { in: registrationIds } : undefined,
      cancelledAt: { not: null },
      releasedAt: null
    },
    select: { id: true }
  });
  if (!rows.length) return 0;
  const ids = rows.map((row) => row.id);
  await tx.ticketIssuance.updateMany({
    where: { registrationId: { in: ids } },
    data: { holdsStock: false }
  });
  await tx.attendeeRegistration.updateMany({
    where: { id: { in: ids } },
    data: { releasedAt: now }
  });
  return rows.length;
}

/** Locks the event and says whether this ticket type can still give one more place. */
export async function claimTicket(
  tx: Transaction,
  eventId: string,
  ticket: TicketType,
  { now: sampled, registrationId }: Claimant = {}
) {
  const event = await lockCapacity(tx, eventId);
  const now = sampled ?? (await capacityNow(tx));
  const full = await placeChecker(tx, event, now, registrationId)(ticket);
  const taken = (await issuedCount(tx, ticket.id)) + (await heldCount(tx, ticket.id, now));
  return { event, state: availability(event, ticket, taken, full, now), taken, full };
}

/** Locks the event and refuses a new registration that does not fit. */
export async function claimSeat(tx: Transaction, eventId: string, ticket?: Entitlement) {
  const event = await lockCapacity(tx, eventId);
  const full = await placeChecker(tx, event, await capacityNow(tx))(ticket);
  if (full) conflict(full + '.');
}

async function everyOverflow(tx: Transaction, eventId: string, now: Date) {
  const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
  const context = await eventLimits(tx, event);
  const { registered, held } = await takenPlaces(tx, eventId, context, now);
  return overflow(context.limits, [...registered, ...held]);
}

/** Runs a change to limits or ticket types, and undoes it if places no longer fit. */
export async function keepWithinLimits<T>(
  tx: Transaction,
  eventId: string,
  change: () => Promise<T>
) {
  await lockCapacity(tx, eventId);
  const now = await capacityNow(tx);
  const was = await everyOverflow(tx, eventId, now);
  const result = await change();
  const broken = worsened(was, await everyOverflow(tx, eventId, now));
  if (broken) conflict(`More places are taken or set aside than ${broken.limit} allows.`);
  return result;
}

export function holdFootprintMatches(
  saved: Prisma.JsonValue,
  current: ReturnType<typeof footprint>
) {
  if (saved === null) return true;
  if (typeof saved !== 'object' || Array.isArray(saved)) return false;
  return (
    saved.ticketId === current.ticketId &&
    saved.allocationId === current.allocationId &&
    saved.validFrom === current.validFrom &&
    saved.validThrough === current.validThrough &&
    saved.units === current.units &&
    JSON.stringify(saved.days) === JSON.stringify(current.days)
  );
}

export async function assertHoldFootprints(tx: Transaction, event: Event, ticketId?: string) {
  const holds = await tx.ticketHold.findMany({
    where: { eventId: event.id, ticketId, ...activeHolds(await capacityNow(tx)) },
    include: { ticket: true }
  });
  for (const hold of holds) {
    if (!holdFootprintMatches(hold.footprint, footprint(event, hold.ticket)))
      conflict('This change affects live reservations. Wait for them to finish or expire.');
  }
}
