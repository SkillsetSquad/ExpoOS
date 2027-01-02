import 'server-only';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { TicketVisibility } from '@prisma/expoos-client';
import { appOrigin } from '@/features/auth/config';
import { conflict, invalid, missing } from '@/features/attendees/common';
import type { Transaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import {
  attendeeScope,
  registrationAttendee,
  requireTicketPermission,
  ticketAudit,
  type TicketContext
} from './access';
import { findTicket, resolveWallTime, ticketWallTime } from './catalogue';

type Restricted = Extract<TicketVisibility, 'HIDDEN' | 'INVITE_ONLY' | 'ACCESS_CODE'>;
const restricted = (visibility: TicketVisibility): visibility is Restricted =>
  visibility === 'HIDDEN' || visibility === 'INVITE_ONLY' || visibility === 'ACCESS_CODE';
const dummyDigest = '0'.repeat(64);

function digest(scope: string, secret: string) {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key) throw new Error('BETTER_AUTH_SECRET is required for ticket credentials.');
  return createHmac('sha256', key)
    .update('expoos/ticket/' + scope + '/' + secret)
    .digest('hex');
}

/** The code emailed to a visitor to show the address is theirs. Worked out again, never stored. */
export const emailCode = (holdId: string, emailKey: string) =>
  String(
    parseInt(digest('checkout-code', holdId + '/' + emailKey).slice(0, 12), 16) % 1e8
  ).padStart(8, '0');

function credentialValue(value: string) {
  const fragment = value.match(/#token=([a-zA-Z0-9._-]+)$/)?.[1];
  return fragment ?? value;
}

export async function verifyCredential(
  tx: Transaction,
  eventId: string | null,
  value: string,
  now: Date
) {
  const [, id = '', secret = ''] =
    /^([a-z0-9]{20,40})\.([a-zA-Z0-9_-]{8,64})$/.exec(credentialValue(value)) ?? [];
  const idValid = /^[a-z0-9]{20,40}$/.test(id);
  const credential = await tx.ticketCredential.findFirst({
    where: { id: idValid ? id : '', eventId: eventId ?? '' },
    include: { ticket: { include: { category: { select: { name: true } } } } }
  });
  const hash = digest(id, secret);
  const valid = timingSafeEqual(
    Buffer.from(hash, 'hex'),
    Buffer.from(credential?.digest ?? dummyDigest, 'hex')
  );
  if (
    !valid ||
    value.endsWith('.') ||
    !credential ||
    credential.ticket.visibility !== credential.visibility ||
    credential.revokedAt ||
    (credential.expiresAt && now >= credential.expiresAt)
  )
    return null;
  return credential;
}

export async function mutateCredential(ctx: TicketContext, operation: string, body: unknown) {
  requireTicketPermission(ctx.canConfigure);
  const { tx, event } = ctx;
  const now = new Date();
  if (operation === 'revoke') {
    const { id, ticketId } = input(z.object({ id: recordId, ticketId: recordId.optional() }), body);
    const row = await tx.ticketCredential.findFirst({
      where: { id, ticketId, eventId: event.id }
    });
    if (!row) return missing();
    if (row.attendeeId) requireTicketPermission(ctx.canIssue);
    if (!row.revokedAt) {
      await tx.ticketCredential.update({ where: { id }, data: { revokedAt: now } });
      await tx.ticketIssuance.updateMany({
        where: { eventId: event.id, credentialId: id, state: 'PENDING' },
        data: { state: 'STALE', reason: 'The invitation was revoked.', decidedAt: now }
      });
      await ticketAudit(ctx, 'Revoked ticket credential', row.ticketId);
    }
    return { id };
  }
  const data = input(
    z.object({
      ticketId: recordId,
      attendeeId: recordId.optional(),
      registrationId: recordId.optional(),
      expiresAt: ticketWallTime.optional(),
      timezone: z.string().optional(),
      rotateId: recordId.optional()
    }),
    body
  );
  if (data.expiresAt && data.timezone !== event.timezone)
    conflict('The event timezone changed. Refresh the form before saving.');
  const type = await findTicket(ctx, data.ticketId);
  if (!restricted(type.visibility) || type.control === 'ARCHIVED')
    conflict('This ticket type cannot have private credentials.');
  const previous = data.rotateId
    ? await tx.ticketCredential.findFirst({
        where: { id: data.rotateId, ticketId: type.id, eventId: event.id, revokedAt: null }
      })
    : null;
  if (data.rotateId && !previous) conflict('The credential changed. Reload before rotating.');
  if (previous?.attendeeId) requireTicketPermission(ctx.canIssue);
  if (type.visibility === 'INVITE_ONLY') requireTicketPermission(ctx.canIssue);
  const chosen = data.registrationId
    ? await registrationAttendee(ctx, data.registrationId)
    : data.attendeeId;
  const attendeeId = type.visibility === 'INVITE_ONLY' ? (chosen ?? previous?.attendeeId) : null;
  if (
    type.visibility === 'INVITE_ONLY' &&
    (!attendeeId ||
      !(await tx.attendee.findFirst({
        where: { ...attendeeScope(ctx), id: attendeeId },
        select: { id: true }
      })))
  )
    invalid('Choose the attendee for this invitation.');
  const expiresAt = data.expiresAt
    ? await resolveWallTime(ctx, data.expiresAt)
    : previous
      ? previous.expiresAt
      : type.visibility === 'INVITE_ONLY'
        ? new Date(now.getTime() + 14 * 86_400_000)
        : null;
  if (expiresAt && expiresAt <= now) invalid('Choose a future credential expiry.');
  const id = randomUUID().replaceAll('-', '');
  const secret = randomBytes(type.visibility === 'ACCESS_CODE' ? 12 : 24).toString('base64url');
  await tx.ticketCredential.create({
    data: {
      id,
      eventId: event.id,
      ticketId: type.id,
      visibility: type.visibility,
      digest: digest(id, secret),
      attendeeId,
      expiresAt
    }
  });
  if (previous) {
    await tx.ticketCredential.update({ where: { id: previous.id }, data: { revokedAt: now } });
    await tx.ticketIssuance.updateMany({
      where: { eventId: event.id, credentialId: previous.id, state: 'PENDING' },
      data: { state: 'STALE', reason: 'The invitation was rotated.', decidedAt: now }
    });
  }
  await ticketAudit(
    ctx,
    previous ? 'Rotated ticket credential' : 'Created ticket credential',
    type.id,
    type.name
  );
  const value = id + '.' + secret;
  return {
    id,
    secret:
      type.visibility === 'ACCESS_CODE'
        ? value
        : appOrigin + '/events/' + event.slug + '/tickets#token=' + value
  };
}
