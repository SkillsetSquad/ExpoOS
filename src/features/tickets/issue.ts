import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Attendee, TicketIssuance, TicketType } from '@prisma/expoos-client';
import {
  active,
  conflict,
  emailKey,
  entry,
  fields,
  invalid,
  missing
} from '@/features/attendees/common';
import { register } from '@/features/attendees/registrations';
import { input, recordId } from '@/features/workspace/validation';
import {
  attendeeScope,
  registrationAttendee,
  requireTicketPermission,
  ticketAudit,
  type TicketContext
} from './access';
import { OperationError } from '@/server/entrypoint-policy';
import { availability } from './availability';
import { issuedCount, registrationCount } from './capacity';
import { findTicket, requestKey, ticketForm } from './catalogue';
import { verifyCredential } from './credentials';

const details = fields.pick({ firstName: true, lastName: true, email: true });
type IssueInput = z.infer<typeof issueInput>;
const issueInput = z.object({
  ticketId: recordId,
  attendeeId: recordId.optional(),
  registrationId: recordId.optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  email: z.string().optional(),
  complimentary: z.boolean(),
  requestId: requestKey,
  token: z.string().max(512).optional()
});

async function selectAttendee(ctx: TicketContext, data: IssueInput) {
  const { tx, actor } = ctx;
  if (data.attendeeId) {
    const person = await tx.attendee.findFirst({
      where: { ...attendeeScope(ctx), id: data.attendeeId }
    });
    return person ?? missing();
  }
  const identity = input(details, { ...data, lastName: data.lastName ?? '' });
  const key = emailKey(identity.email);
  if (await tx.attendee.findFirst({ where: { ...active, emailKey: key }, select: { id: true } }))
    conflict('This email is already in use. Choose a registered attendee or ask an administrator.');
  return tx.attendee.create({
    data: {
      ...identity,
      organizationId: active.organizationId,
      emailKey: key,
      source: 'Ticket',
      tags: [],
      socials: [],
      entries: { create: entry(actor, 'Created during ticket issuance') }
    }
  });
}

async function checkIssuance(
  ctx: TicketContext,
  ticket: TicketType,
  attendee: Attendee,
  now: Date
) {
  const { tx, event } = ctx;
  const registration = await tx.attendeeRegistration.findFirst({
    where: { eventId: event.id, attendeeId: attendee.id, cancelledAt: null },
    select: { id: true }
  });
  const counts = {
    issued: await issuedCount(tx, ticket.id),
    registered: registration ? 0 : await registrationCount(tx, event.id)
  };
  const state = availability(
    registration ? { ...event, ticketCapacity: null } : event,
    ticket,
    counts.registered,
    counts.issued,
    now
  );
  return { registration, state };
}

function storedTicket(ctx: TicketContext, type: TicketType, complimentary: boolean) {
  return {
    state: 'ISSUED' as const,
    snapshot: ticketForm(type, ctx.event.timezone),
    complimentary: type.pricing === 'PAID' && complimentary,
    code: randomUUID().replaceAll('-', '').toUpperCase(),
    decidedAt: new Date()
  };
}

function checkComplimentary(type: TicketType, complimentary: boolean) {
  if (type.pricing === 'PAID' && !complimentary)
    invalid('Confirm complimentary issuance for this paid ticket.');
}

export async function issueTicket(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { tx, event, actor } = ctx;
  const data = input(issueInput, body);
  if (data.registrationId) {
    if (data.attendeeId) invalid('Send attendeeId or registrationId, not both.');
    data.attendeeId = await registrationAttendee(ctx, data.registrationId);
  }
  const previous = await tx.ticketIssuance.findUnique({
    where: { eventId_requestId: { eventId: event.id, requestId: data.requestId } },
    include: { attendee: { select: { emailKey: true } } }
  });
  if (previous) {
    if (
      previous.ticketId !== data.ticketId ||
      (data.attendeeId
        ? previous.attendeeId !== data.attendeeId
        : previous.attendee.emailKey !== emailKey(data.email ?? ''))
    )
      conflict('This request ID was already used. Open a fresh issuance form.');
    if (previous.state === 'PENDING') return { id: previous.id, status: 'pending' };
    if (previous.state === 'ISSUED')
      return { id: previous.id, status: 'issued', code: previous.code };
    conflict('This request is closed. Open a fresh issuance form.');
  }

  const ticket = await findTicket(ctx, data.ticketId);
  checkComplimentary(ticket, data.complimentary);
  const attendee = await selectAttendee(ctx, data);
  const occupied = await tx.ticketIssuance.findFirst({
    where: { eventId: event.id, attendeeId: attendee.id, state: { in: ['PENDING', 'ISSUED'] } }
  });
  if (occupied)
    conflict('This attendee already has an active ticket or approval request for the event.');
  const now = new Date();
  let credentialId: string | undefined;
  if (data.token) {
    const invite = await verifyCredential(tx, event.id, data.token, now);
    if (
      !invite ||
      invite.visibility !== 'INVITE_ONLY' ||
      invite.attendeeId !== attendee.id ||
      invite.ticketId !== ticket.id
    )
      invalid('This invitation is unavailable for the selected attendee and ticket.');
    credentialId = invite.id;
  }
  const { registration, state } = await checkIssuance(ctx, ticket, attendee, now);
  if (state.status !== 'AVAILABLE') conflict(state.reason + '.');

  const pending = ticket.approvalRequired;
  const registrationId =
    registration?.id ??
    (pending ? undefined : (await register(tx, actor, event.id, attendee, 'Ticket', [])).id);
  const stored = await tx.ticketIssuance.create({
    data: {
      eventId: event.id,
      ticketId: ticket.id,
      attendeeId: attendee.id,
      requestId: data.requestId,
      credentialId,
      registrationId,
      ...(pending
        ? { state: 'PENDING', complimentary: data.complimentary }
        : storedTicket(ctx, ticket, data.complimentary))
    }
  });
  await ticketAudit(
    ctx,
    pending ? 'Requested ticket approval' : 'Issued ticket',
    stored.id,
    ticket.name
  );
  return pending
    ? { id: stored.id, status: 'pending' }
    : { id: stored.id, status: 'issued', code: stored.code };
}

async function closeRequest(
  ctx: TicketContext,
  row: TicketIssuance,
  state: 'DECLINED' | 'STALE',
  reason: string
) {
  await ctx.tx.ticketIssuance.update({
    where: { id: row.id },
    data: { state, reason, decidedAt: new Date() }
  });
  await ticketAudit(
    ctx,
    state === 'DECLINED' ? 'Declined ticket request' : 'Closed stale ticket request',
    row.id
  );
  return { id: row.id, status: state.toLowerCase(), reason };
}

export async function decideTicket(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canConfigure && ctx.canIssue);
  const { tx, event, actor } = ctx;
  const data = input(
    z.object({
      id: recordId,
      approve: z.boolean(),
      reason: z.string().trim().max(1000).optional(),
      complimentary: z.boolean().optional()
    }),
    body
  );
  const row = await tx.ticketIssuance.findFirst({
    where: { id: data.id, eventId: event.id },
    include: { ticket: true, attendee: true, credential: true }
  });
  if (!row) return missing();
  if (row.state !== 'PENDING') conflict('This request has already been resolved.');
  if (!data.approve) {
    if (!data.reason) invalid('Enter a reason for declining the request.');
    return closeRequest(ctx, row, 'DECLINED', data.reason);
  }
  const now = new Date();
  if (
    row.attendee.mergedIntoId ||
    (row.credentialId &&
      (!row.credential ||
        row.credential.attendeeId !== row.attendeeId ||
        row.credential.revokedAt ||
        (row.credential.expiresAt && row.credential.expiresAt <= now)))
  )
    return closeRequest(ctx, row, 'STALE', 'The attendee or invitation changed.');
  const { registration, state } = await checkIssuance(ctx, row.ticket, row.attendee, now);
  if (row.registrationId && row.registrationId !== registration?.id)
    return closeRequest(ctx, row, 'STALE', 'The original registration was cancelled.');
  if (state.status === 'ARCHIVED' || state.status === 'SALES_ENDED')
    return closeRequest(ctx, row, 'STALE', state.reason);
  if (state.status !== 'AVAILABLE') conflict(state.reason + '.');
  const complimentary = data.complimentary === true;
  checkComplimentary(row.ticket, complimentary);
  // Registering copies the shared profile into this event, where the key could then read it.
  if (!registration && ctx.eventOnly)
    throw new OperationError(
      403,
      'This person is not registered for the event. Approve in the dashboard or with an all-events key.'
    );
  const registrationId =
    registration?.id ?? (await register(tx, actor, event.id, row.attendee, 'Ticket', [])).id;
  const saved = await tx.ticketIssuance.update({
    where: { id: row.id },
    data: { ...storedTicket(ctx, row.ticket, complimentary), registrationId }
  });
  await ticketAudit(ctx, 'Approved and issued ticket', saved.id, row.ticket.name);
  return { id: saved.id, status: 'issued', code: saved.code };
}

export async function voidTicket(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { id } = input(z.object({ id: recordId }), body);
  const { tx, event } = ctx;
  const row = await tx.ticketIssuance.findFirst({ where: { id, eventId: event.id } });
  if (!row) return missing();
  if (row.state !== 'ISSUED') conflict('Only an issued ticket can be voided.');
  await tx.ticketIssuance.update({
    where: { id },
    data: { state: 'VOIDED', reason: 'Voided by staff', decidedAt: new Date() }
  });
  await ticketAudit(ctx, 'Voided ticket', id);
  return { id };
}
