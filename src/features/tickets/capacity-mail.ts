import 'server-only';
import type { CapacityJob, Prisma } from '@prisma/expoos-client';
import { z } from 'zod';
import { appOrigin } from '@/features/auth/config';
import { readEmailSettings } from '@/features/email/data';
import { configuredTransport } from '@/features/email/delivery';
import { runSmtp, SmtpError } from '@/features/email/smtp';
import { organizationId } from '@/features/workspace/model';
import { getPrisma } from '@/server/db/prisma';
import { offerToken } from './waitlist';

const stockPayload = z.object({ membershipId: z.string(), subject: z.string(), text: z.string() });
const waitlistPayload = z.object({ entryId: z.string() });
const retrySeconds = [30, 120, 600, 1800, 7200];

async function message(job: CapacityJob) {
  const db = getPrisma();
  if (job.kind === 'STOCK_MAIL') {
    const { membershipId, subject, text } = stockPayload.parse(job.payload);
    const membership = await db.membership.findFirst({
      where: { id: membershipId, organizationId, removedAt: null, user: { disabled: false } },
      include: { user: { select: { email: true } } }
    });
    if (!membership) return null;
    if (
      !['OWNER', 'ADMIN'].includes(membership.role) &&
      !(await db.event.count({ where: { id: job.eventId, managerId: membershipId } }))
    )
      return null;
    return { to: membership.user.email, subject, text };
  }

  const { entryId } = waitlistPayload.parse(job.payload);
  const entry = await db.waitlistEntry.findFirst({
    where: {
      id: entryId,
      eventId: job.eventId,
      state: 'OFFERED',
      event: { waitlistEnabled: true },
      offerHold: {
        expiresAt: { gt: new Date() },
        expiredAt: null,
        releasedAt: null,
        confirmedAt: null
      }
    },
    include: { event: { select: { name: true, slug: true } }, ticket: { select: { name: true } } }
  });
  if (!entry?.offerHoldId) return null;
  const subject = `A place is available for ${entry.event.name}`;
  const link = `${appOrigin}/events/${entry.event.slug}/tickets#waitlist=${entry.id}.${offerToken(entry.offerHoldId)}`;
  return {
    to: entry.emailKey,
    subject,
    text: `Claim your ${entry.ticket.name} place before the offer expires:\n\n${link}`
  };
}

/** Claim jobs without holding database locks while SMTP is in progress. */
export async function dispatchCapacityMail(eventId?: string) {
  const smtp = configuredTransport(await readEmailSettings());
  if (!smtp) return;
  const db = getPrisma();
  await db.capacityJob.updateMany({
    where: { eventId, leaseUntil: { lte: new Date() }, finishedAt: null },
    data: { finishedAt: new Date(), error: 'Delivery outcome unknown. Review before replaying.' }
  });
  const jobs = await db.$queryRaw<CapacityJob[]>`
    WITH ready AS (
      SELECT id FROM "CapacityJob"
      WHERE "finishedAt" IS NULL AND "leaseUntil" IS NULL AND "availableAt" <= clock_timestamp()
        AND (${eventId ?? null}::text IS NULL OR "eventId" = ${eventId ?? null})
      ORDER BY "availableAt", id LIMIT 8 FOR UPDATE SKIP LOCKED
    )
    UPDATE "CapacityJob" job SET "leaseUntil" = clock_timestamp() + interval '2 minutes',
      attempts = attempts + 1 FROM ready WHERE job.id = ready.id RETURNING job.*`;
  await Promise.all(
    jobs.map(async (job) => {
      let data: Prisma.CapacityJobUpdateManyMutationInput;
      let sending = false;
      try {
        const mail = await message(job);
        sending = true;
        if (mail) await runSmtp(smtp, mail);
        data = { finishedAt: new Date(), error: null };
      } catch (error) {
        // Anything that failed before the server could have the message is safe to repeat.
        const knownFailure =
          !sending ||
          (error instanceof SmtpError &&
            (error.unsent ||
              ['hostname', 'authentication', 'rejected', 'tls'].includes(error.reason)));
        const delay = retrySeconds[job.attempts - 1];
        data =
          knownFailure && delay
            ? {
                availableAt: new Date(Date.now() + delay * 1000),
                leaseUntil: null,
                error: 'Delivery failed. Trying again.'
              }
            : {
                finishedAt: new Date(),
                error: knownFailure
                  ? 'Delivery retry limit reached.'
                  : 'Delivery outcome unknown. Review before replaying.'
              };
      }
      await db.capacityJob.updateMany({
        where: { id: job.id, attempts: job.attempts, leaseUntil: job.leaseUntil, finishedAt: null },
        data
      });
    })
  );
}
