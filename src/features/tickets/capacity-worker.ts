import 'server-only';
import { getPrisma } from '@/server/db/prisma';
import { queueStockAlerts } from './alerts';
import { capacityNow, capacityTransaction, lockCapacity } from './capacity';
import { dispatchCapacityMail } from './capacity-mail';
import { offerFreedPlaces } from './waitlist';

export async function sweepCapacityEvent(eventId: string, reconcileAlerts = true) {
  return capacityTransaction(async (tx) => {
    const event = await lockCapacity(tx, eventId);
    const now = await capacityNow(tx);
    const expired = await tx.ticketHold.updateManyAndReturn({
      where: {
        eventId,
        confirmedAt: null,
        releasedAt: null,
        expiredAt: null,
        expiresAt: { lte: now }
      },
      data: { expiredAt: now },
      select: { id: true }
    });
    await tx.waitlistEntry.updateMany({
      where: {
        eventId,
        state: 'OFFERED',
        offerHold: { OR: [{ expiredAt: { not: null } }, { releasedAt: { not: null } }] }
      },
      data: { state: 'EXPIRED', tokenDigest: null, revision: { increment: 1 } }
    });
    const offered = await offerFreedPlaces(tx, event);
    if (reconcileAlerts) await queueStockAlerts(tx, event);
    return { expired: expired.length, offered };
  });
}

/** Periodic reconciliation also wakes queues when capacity changes while the worker is stopped. */
export async function runCapacityWorker() {
  const db = getPrisma();
  let cursor: string | undefined;
  do {
    const events = await db.event.findMany({
      where: {
        id: cursor ? { gt: cursor } : undefined,
        OR: [
          { status: { in: ['PUBLISHED', 'LIVE'] } },
          { waitlistEnabled: true },
          {
            ticketHolds: {
              some: {
                confirmedAt: null,
                releasedAt: null,
                expiredAt: null,
                expiresAt: { lte: new Date() }
              }
            }
          }
        ]
      },
      orderBy: { id: 'asc' },
      take: 50,
      select: { id: true }
    });
    for (const event of events) {
      try {
        await sweepCapacityEvent(event.id);
      } catch (error) {
        console.error('ExpoOS capacity reconciliation failed', event.id, error);
      }
    }
    cursor = events.length === 50 ? events.at(-1)?.id : undefined;
  } while (cursor);
  await dispatchCapacityMail();
}

export function startCapacityWorker() {
  if (process.env.CAPACITY_WORKER === 'off') return;
  async function tick() {
    try {
      await runCapacityWorker();
    } catch (error) {
      console.error('ExpoOS capacity worker failed', error);
    } finally {
      setTimeout(tick, 30_000).unref();
    }
  }
  setTimeout(tick, 30_000).unref();
}
