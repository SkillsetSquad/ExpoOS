import 'server-only';
import type { Event } from '@prisma/expoos-client';
import { readEmailSettings } from '@/features/email/data';
import { configuredTransport } from '@/features/email/delivery';
import { runSmtp } from '@/features/email/smtp';
import type { Transaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { getPrisma } from '@/server/db/prisma';
import { capacityTransaction, eventLimits, lockCapacity, takenPlaces, usesStock } from './capacity';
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

async function emailTeam(event: Event, news: StockLevel[]) {
  const smtp = configuredTransport(await readEmailSettings());
  if (!smtp) return;
  const team = await getPrisma().membership.findMany({
    where: {
      organizationId,
      removedAt: null,
      user: { disabled: false },
      OR: [{ role: { in: ['OWNER', 'ADMIN'] } }, { id: event.managerId ?? '' }]
    },
    select: { user: { select: { email: true } } }
  });
  const subject = news.some((item) => item.level === 'SOLD_OUT')
    ? `Sold out: ${event.name}`
    : `Running low: ${event.name}`;
  const text = `${event.name}\n\n${news.map(stockText).join('\n')}\n\nOpen Tickets in ExpoOS to see capacity.`;
  // Not awaited: a slow mail server must not slow the sale that caused the warning.
  void Promise.allSettled(
    team.map(({ user }) => runSmtp(smtp, { to: user.email, subject, text }))
  ).then((results) => {
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed) console.error('ExpoOS could not send stock warnings', event.id, failed);
  });
}

/**
 * Warns the team about anything newly low or sold out. Each warning goes once, and again only
 * after that stock has recovered. Call it after the change is committed.
 */
export async function announceStock(eventId: string) {
  try {
    const { event, news } = await capacityTransaction(async (tx) => {
      const event = await lockCapacity(tx, eventId);
      const levels = await currentStock(tx, event, new Date());
      const sent = await tx.stockAlert.findMany({ where: { eventId } });
      await tx.stockAlert.deleteMany({
        where: { eventId, scope: { notIn: levels.map((item) => item.scope) } }
      });
      for (const { scope, level } of levels)
        await tx.stockAlert.upsert({
          where: { eventId_scope: { eventId, scope } },
          create: { eventId, scope, level },
          update: { level }
        });
      const news = levels.filter((item) => {
        const prior = sent.find((row) => row.scope === item.scope);
        return !prior || (prior.level === 'LOW' && item.level === 'SOLD_OUT');
      });
      return { event, news };
    });
    if (news.length) await emailTeam(event, news);
    return news;
  } catch (error) {
    // The change it follows is saved, so a failed warning must not report that as failed.
    console.error('ExpoOS could not announce stock levels', eventId, error);
    return [];
  }
}
