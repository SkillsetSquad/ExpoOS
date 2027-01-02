import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Attendee, Event, TicketIssuance, TicketType } from '@prisma/expoos-client';
import {
  active,
  conflict,
  emailKey,
  entry,
  fields,
  invalid,
  missing,
  type Actor
} from '@/features/attendees/common';
import type { Transaction } from '@/features/workspace/data';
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
import { capacityNow, claimTicket, lockCapacity } from './capacity';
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
  const { state } = await claimTicket(tx, event.id, ticket, {
    now,
    registrationId: registration?.id
  });
  return { registration, state };
}

function storedTicket(event: Pick<Event, 'timezone'>, type: TicketType, complimentary: boolean) {
  return {
    state: 'ISSUED' as const,
    snapshot: ticketForm(type, event.timezone),
    complimentary: type.pricing === 'PAID' && complimentary,
    code: randomUUID().replaceAll('-', '').toUpperCase(),
    decidedAt: new Date()
  };
}

/** Writes a ticket or an approval request, registering the holder of a ticket if needed. */
export async function createIssuance(
  tx: Transaction,
  actor: Actor,
  event: Pick<Event, 'id' | 'timezone'>,
  ticket: TicketType,
  attendee: Attendee,
  {
    pending = false,
    registration,
    saved,
    source = 'Ticket',
    complimentary,
    ...data
  }: {
    requestId: string;
    complimentary: boolean;
    pending?: boolean;
    registration?: { id: string } | null;
    /** What to keep on a new registration, when it is less than the whole profile. */
    saved?: Parameters<typeof register>[6];
    source?: string;
    credentialId?: string;
    paymentReference?: string;
  }
) {
  const registrationId =
    registration?.id ??
    (pending
      ? undefined
      : (await register(tx, actor, event.id, attendee, source, [], saved, ticket)).id);
  return tx.ticketIssuance.create({
    data: {
      ...data,
      eventId: event.id,
      ticketId: ticket.id,
      attendeeId: attendee.id,
      registrationId,
      ...(pending
        ? { state: 'PENDING', complimentary }
        : storedTicket(event, ticket, complimentary))
    }
  });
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
  const now = await capacityNow(tx);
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
  const stored = await createIssuance(tx, actor, event, ticket, attendee, {
    requestId: data.requestId,
    complimentary: data.complimentary,
    pending,
    registration,
    credentialId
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
  const now = await capacityNow(tx);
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
    registration?.id ??
    (await register(tx, actor, event.id, row.attendee, 'Ticket', [], undefined, row.ticket)).id;
  const saved = await tx.ticketIssuance.update({
    where: { id: row.id },
    data: { ...storedTicket(event, row.ticket, complimentary), registrationId }
  });
  await ticketAudit(ctx, 'Approved and issued ticket', saved.id, row.ticket.name);
  return { id: saved.id, status: 'issued', code: saved.code };
}

export async function voidTicket(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { id } = input(z.object({ id: recordId }), body);
  const { tx, event } = ctx;
  await lockCapacity(tx, event.id);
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

/** Replaces a free ticket on the same registration. Both stock changes commit together. */
export async function exchangeTicket(ctx: TicketContext, body: unknown) {
  requireTicketPermission(ctx.canIssue);
  const { tx, event, actor } = ctx;
  const data = input(
    z.strictObject({
      id: recordId,
      ticketId: recordId,
      requestId: requestKey,
      reason: z.string().trim().min(1).max(300)
    }),
    body
  );
  const key = { eventId: event.id, operation: 'exchange-ticket', requestId: data.requestId };
  const fingerprint = JSON.stringify(data);
  const receipt = await tx.capacityReceipt.findUnique({
    where: { eventId_operation_requestId: key }
  });
  if (receipt) {
    if (receipt.input !== fingerprint) conflict('This request ID was already used.');
    return receipt.result as { id: string; status: 'issued'; code: string };
  }
  const source = await tx.ticketIssuance.findFirst({
    where: { id: data.id, eventId: event.id },
    include: { ticket: true, attendee: true, registration: true }
  });
  if (!source) return missing();
  const pricing =
    (source.snapshot as { pricing?: string } | null)?.pricing ?? source.ticket.pricing;
  if (source.state !== 'ISSUED' || !source.registration || source.registration.cancelledAt)
    return conflict('Only an issued ticket for an active registration can be exchanged.');
  if (pricing !== 'FREE' || source.paymentReference)
    return conflict('Only free tickets can be exchanged here.');
  const target = await findTicket(ctx, data.ticketId);
  if (
    target.id === source.ticketId ||
    target.pricing !== 'FREE' ||
    target.approvalRequired ||
    target.visibility === 'INVITE_ONLY'
  )
    return invalid(
      'Choose a different free ticket that does not require approval or an invitation.'
    );
  const now = await capacityNow(tx);
  const { registration, state } = await checkIssuance(ctx, target, source.attendee, now);
  if (state.status !== 'AVAILABLE') return conflict(state.reason + '.');
  if (registration?.id !== source.registration.id) return conflict('The registration changed.');
  await tx.ticketIssuance.update({
    where: { id: source.id },
    data: { state: 'VOIDED', reason: data.reason, decidedAt: now }
  });
  const issued = await createIssuance(tx, actor, event, target, source.attendee, {
    requestId: 'exchange-' + data.requestId,
    complimentary: false,
    registration
  });
  const result = { id: issued.id, status: 'issued' as const, code: issued.code! };
  await ticketAudit(ctx, 'Exchanged ticket: ' + data.reason, source.id, target.name);
  await tx.capacityReceipt.create({ data: { ...key, input: fingerprint, result } });
  return result;
}
