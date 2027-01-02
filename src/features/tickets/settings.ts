import 'server-only';
import { z } from 'zod';
import type { Event } from '@prisma/expoos-client';
import { conflict, invalid, label, missing } from '@/features/attendees/common';
import { readEmailSettings } from '@/features/email/data';
import type { Transaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { ticketAudit, type TicketContext } from './access';
import { currentStock } from './alerts';
import type { CapacityView } from './api';
import {
  assertHoldFootprints,
  eventLimits,
  keepWithinLimits,
  releaseKept,
  takenPlaces
} from './capacity';
import { eventDays, tally } from './ledger';

const count = z.number().int().min(0).max(2147483647);

const settings = z.object({
  capacity: count.nullable().optional(),
  dailyCapacity: count.nullable().optional(),
  days: z
    .array(z.object({ day: z.iso.date(), capacity: count }))
    .max(366)
    .optional(),
  holdMinutes: z.number().int().min(1, 'Hold a place for 1 to 1440 minutes.').max(1440).optional(),
  lowStockPercent: z.number().int().min(0).max(100).optional(),
  cancellationPolicy: z.enum(['RELEASE', 'KEEP']).optional(),
  publicCheckout: z.boolean().optional()
});

/** Changes only the settings sent. Per-day limits are replaced as a whole. */
export async function saveCapacity(ctx: TicketContext, body: unknown) {
  const { tx, event } = ctx;
  const { capacity, days, ...fields } = input(settings, body);
  if (days) {
    const valid = eventDays(event.startDate, event.endDate);
    if (days.some((item) => !valid.includes(item.day))) invalid('Choose days of this event.');
    if (new Set(days.map((item) => item.day)).size !== days.length)
      invalid('Give each day one capacity.');
  }
  await keepWithinLimits(tx, event.id, async () => {
    await tx.event.update({
      where: { id: event.id },
      data: { ...fields, ticketCapacity: capacity }
    });
    if (days) {
      await tx.eventDayCapacity.deleteMany({ where: { eventId: event.id } });
      await tx.eventDayCapacity.createMany({
        data: days.map((item) => ({
          eventId: event.id,
          day: new Date(item.day),
          capacity: item.capacity
        }))
      });
    }
  });
  const onlyTotal =
    capacity !== undefined && !days && Object.values(fields).every((value) => value === undefined);
  await ticketAudit(
    ctx,
    !onlyTotal
      ? 'Updated capacity settings'
      : capacity === null
        ? 'Removed event ticket capacity'
        : 'Set event ticket capacity to ' + capacity,
    event.id,
    event.name
  );
  return { id: event.id };
}

const allocation = z.object({
  id: recordId.optional(),
  name: label,
  capacity: count,
  counting: z.enum(['PER_DAY', 'EVENT']),
  isDefault: z.boolean().default(false)
});

export async function saveAllocation(ctx: TicketContext, body: unknown) {
  const { tx, event } = ctx;
  const { id, ...data } = input(allocation, body);
  const saved = await keepWithinLimits(tx, event.id, async () => {
    const all = await tx.capacityAllocation.findMany({ where: { eventId: event.id } });
    const prior = id ? (all.find((row) => row.id === id) ?? missing()) : null;
    if (all.some((row) => row.id !== id && row.name.toLowerCase() === data.name.toLowerCase()))
      conflict('An allocation with this name already exists.');
    if (!prior && all.length >= 50) conflict('An event can have up to 50 allocations.');
    if (data.isDefault)
      await tx.capacityAllocation.updateMany({
        where: { eventId: event.id, isDefault: true },
        data: { isDefault: false }
      });
    return prior
      ? tx.capacityAllocation.update({ where: { id: prior.id }, data })
      : tx.capacityAllocation.create({
          data: {
            ...data,
            eventId: event.id,
            position: Math.max(-1, ...all.map((row) => row.position)) + 1
          }
        });
  });
  await ticketAudit(ctx, id ? 'Updated allocation' : 'Created allocation', saved.id, saved.name);
  return { id: saved.id };
}

export async function removeAllocation(ctx: TicketContext, body: unknown) {
  const { tx, event } = ctx;
  const { id } = input(z.object({ id: recordId }), body);
  const row = await tx.capacityAllocation.findFirst({ where: { id, eventId: event.id } });
  if (!row) return missing();
  await keepWithinLimits(tx, event.id, async () => {
    await tx.capacityAllocation.delete({ where: { id } });
    await assertHoldFootprints(tx, event);
  });
  await ticketAudit(ctx, 'Removed allocation', id, row.name);
  return { id };
}

export async function releaseKeptPlaces(ctx: TicketContext) {
  const { tx, event } = ctx;
  const released = await releaseKept(tx, event.id);
  if (released)
    await ticketAudit(ctx, `Released ${released} cancelled places`, event.id, event.name);
  return { id: event.id, released };
}

/** Limits and how full they are, for the organizer. */
export async function capacityView(
  tx: Transaction,
  event: Event,
  now: Date
): Promise<CapacityView> {
  const context = await eventLimits(tx, event);
  const { limits, allocations, overrides } = context;
  const taken = await takenPlaces(tx, event.id, context, now);
  const used = tally(limits, taken.registered);
  const total = tally(limits, [...taken.registered, ...taken.held]);
  const smtp = await readEmailSettings(tx);
  const peak = (row: (typeof used.allocations)[number]) =>
    row.counting === 'PER_DAY' && limits.days.length ? Math.max(...row.byDay) : row.used;
  return {
    dailyCapacity: event.dailyCapacity,
    holdMinutes: event.holdMinutes,
    lowStockPercent: event.lowStockPercent,
    cancellationPolicy: event.cancellationPolicy,
    publicCheckout: event.publicCheckout,
    emailReady: Boolean(smtp?.hostname && smtp.passwordEncrypted && smtp.fromAddress),
    allocations: allocations.map(({ id, name, capacity, counting, isDefault }, i) => {
      const registered = peak(used.allocations[i]);
      return {
        id,
        name,
        capacity,
        counting,
        isDefault,
        used: registered,
        held: peak(total.allocations[i]) - registered
      };
    }),
    days: used.days.map((row, i) => ({
      day: row.day,
      override: overrides.get(row.day) ?? null,
      capacity: row.capacity,
      used: row.used,
      held: total.days[i].used - row.used
    })),
    held: total.total - used.total,
    kept: await tx.attendeeRegistration.count({
      where: { eventId: event.id, cancelledAt: { not: null }, releasedAt: null }
    }),
    alerts: (await currentStock(tx, event, now)).map(({ label, level, left }) => ({
      label,
      level,
      left
    }))
  };
}
