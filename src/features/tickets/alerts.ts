import 'server-only';
import type { Event } from '@prisma/expoos-client';
import { readEmailSettings } from '@/features/email/data';
import { configuredTransport } from '@/features/email/delivery';
import type { Transaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import {
  capacityNow,
  capacityTransaction,
  eventLimits,
  lockCapacity,
  takenPlaces,
  usesStock
} from './capacity';
import { stockLevels, type StockLevel } from './ledger';

/** Registrations and tickets only: a hold that may yet lapse is not worth a warning. */
export async function currentStock(tx: Transaction, event: Event, now: Date) {
  const context = await eventLimits(tx, event);
  const { registered } = await takenPlaces(tx, event.id, context, now);
  const types = await tx.ticketType.findMany({
    where: { eventId: event.id, control: { in: ['OPEN', 'PAUSED'] } },
    select: {
      id: true,
      name: true,
      inventory: true,
      _count: { select: { issuances: { where: usesStock } } }
    }
  });
  return stockLevels(
    context.limits,
    registered,
    types.map(({ _count: count, ...type }) => ({ ...type, taken: count.issuances })),
    event.lowStockPercent
  );
}

export const stockText = ({ label, level, left }: StockLevel) =>
  level === 'SOLD_OUT' ? `${label}: sold out` : `${label}: ${left} left`;

/** Persist the baseline and its mail jobs together under the event lock. */
export async function queueStockAlerts(tx: Transaction, event: Event) {
  const eventId = event.id;
  const levels = await currentStock(tx, event, await capacityNow(tx));
  const before = await tx.stockAlert.findMany({ where: { eventId } });
  await tx.stockAlert.deleteMany({
    where: { eventId, scope: { notIn: levels.map((item) => item.scope) } }
  });
  const news = levels.filter((item) => {
    const prior = before.find((row) => row.scope === item.scope);
    return !prior || (prior.level === 'LOW' && item.level === 'SOLD_OUT');
  });
  for (const { scope, level } of levels) {
    if (before.find((row) => row.scope === scope)?.level === level) continue;
    await tx.stockAlert.upsert({
      where: { eventId_scope: { eventId, scope } },
      create: { eventId, scope, level },
      update: { level }
    });
  }
  // Without mail settings nothing is queued, or old warnings would all go out once they are added.
  const smtp = news.length ? await readEmailSettings(tx) : null;
  if (smtp?.hostname && smtp.username && smtp.passwordEncrypted && smtp.fromAddress) {
    const team = await tx.membership.findMany({
      where: {
        organizationId,
        removedAt: null,
        user: { disabled: false },
        OR: [{ role: { in: ['OWNER', 'ADMIN'] } }, { id: event.managerId ?? '' }]
      },
      select: { id: true }
    });
    const subject = news.some((item) => item.level === 'SOLD_OUT')
      ? `Sold out: ${event.name}`
      : `Running low: ${event.name}`;
    const text = `${event.name}\n\n${news.map(stockText).join('\n')}\n\nOpen Tickets in ExpoOS to see capacity.`;
    await tx.capacityJob.createMany({
      data: team.map(({ id }) => ({
        eventId,
        kind: 'STOCK_MAIL',
        payload: { membershipId: id, subject, text }
      }))
    });
  }
  return news;
}

/** Refresh stock after legacy writers and kick immediate delivery when SMTP is configured. */
export async function announceStock(eventId: string, reconcile = true) {
  try {
    const news = reconcile
      ? await capacityTransaction(async (tx) => {
          const event = await lockCapacity(tx, eventId);
          return queueStockAlerts(tx, event);
        })
      : [];
    if (configuredTransport(await readEmailSettings())) {
      const { dispatchCapacityMail } = await import('./capacity-mail');
      void dispatchCapacityMail(eventId).catch((error) =>
        console.error('ExpoOS could not deliver stock warnings', eventId, error)
      );
    }
    return news;
  } catch (error) {
    console.error('ExpoOS could not announce stock levels', eventId, error);
    return [];
  }
}
