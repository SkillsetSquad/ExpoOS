import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Event, TicketType } from '@prisma/expoos-client';
import { conflict, emailKey, fields, invalid, missing } from '@/features/attendees/common';
import { submittedAttendee } from '@/features/attendees/registrations';
import { heldForms, validateHeldForms, versionAnswers } from '@/features/forms/pins';
import type { VersionAnswers } from '@/features/forms/definition';
import { sendEmail } from '@/features/email/delivery';
import type { Transaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { OperationError } from '@/server/entrypoint-policy';
import { announceStock, queueStockAlerts } from './alerts';
import { activeHolds, capacityNow, capacityTransaction, lockCapacity } from './capacity';
import { emailCode, verifyCredential } from './credentials';
import { confirmHold, createHold, releaseHold } from './holds';
import { checkoutEmailReady, clientKey, openToVisitors, publicEvent, withinLimit } from './public';
import { offerFreedPlaces } from './waitlist';

const actor = { id: 'public-checkout', name: 'Public checkout' };
const source = 'Public checkout';
const expired = 'This reservation expired. Reserve a place again.';

/** Per minute, except `holds`, which is how many one visitor may have running. */
export const checkoutLimits = { client: 60, shared: 600, email: 3, code: 5, holds: 10 };

// The browser makes this up, and only it knows it, so it stands for the visitor's reservation.
const requestId = z.uuid();
const holdBody = z.strictObject({
  ticketId: recordId,
  requestId,
  token: z.string().max(512).optional()
});
const confirmBody = z.strictObject({
  requestId,
  answers: versionAnswers.optional(),
  code: z.string().trim().max(20).optional(),
  ...fields.pick({ firstName: true, lastName: true, email: true }).shape
});
const releaseBody = z.strictObject({ requestId });

async function openEvent(tx: Transaction, slug: unknown) {
  const event = await publicEvent(tx, slug);
  if (!event?.publicCheckout) return missing();
  if (!(await checkoutEmailReady(tx))) conflict('Registration is not available right now.');
  return event;
}

const unavailable = () => conflict('This ticket is not open for registration here.');

async function mayRegister(
  tx: Transaction,
  event: Event,
  ticket: TicketType,
  token: string | undefined
) {
  if (!openToVisitors(event, ticket) || !['OPEN', 'PAUSED'].includes(ticket.control)) return false;
  if (ticket.visibility === 'PUBLIC') return true;
  const credential = await verifyCredential(tx, event.id, token?.trim() ?? '', new Date());
  return credential?.ticketId === ticket.id;
}

function hold(slug: unknown, body: unknown, client: string | null, limit: number) {
  const data = input(holdBody, body);
  return capacityTransaction(async (tx) => {
    const prior = await openEvent(tx, slug);
    const event = await lockCapacity(tx, prior.id);
    if (!event.publicCheckout || !['PUBLISHED', 'LIVE'].includes(event.status))
      return unavailable();
    const clock = await capacityNow(tx);
    const ticket = await tx.ticketType.findFirst({
      where: { id: data.ticketId, eventId: event.id }
    });
    if (!ticket || !(await mayRegister(tx, event, ticket, data.token))) return unavailable();
    if (
      client &&
      (await tx.ticketHold.count({
        where: {
          clientKey: client,
          ...activeHolds(clock),
          requestId: { not: data.requestId }
        }
      })) >= limit
    )
      throw new OperationError(429, 'Finish or cancel your other reservations first.');
    const row = await createHold(tx, event.id, {
      ticketId: ticket.id,
      requestId: data.requestId,
      source: 'PUBLIC',
      clientKey: client
    });
    return {
      expiresAt: row.expiresAt.toISOString(),
      // The visitor's clock may be wrong, so the countdown starts from this.
      expiresIn: Math.max(0, Math.round((row.expiresAt.getTime() - clock.getTime()) / 1000))
    };
  });
}

type Mail = { eventId: string; subject: string; text: string };

// No names in any email: anyone can type any address, so nothing they wrote is sent to it.
async function send(to: string, { eventId, subject, text }: Mail) {
  try {
    await sendEmail({ to, subject, text });
  } catch (error) {
    console.error('ExpoOS could not send a checkout email', eventId, error);
    throw new OperationError(503, 'We could not send the email. Try again in a moment.');
  }
}

const tooMany = () => new OperationError(429, 'Too many attempts. Try again in a minute.');

function findHold(tx: Transaction, eventId: string, id: string) {
  return tx.ticketHold.findFirst({
    where: { eventId, requestId: id, source: 'PUBLIC' },
    include: { ticket: true }
  });
}

/** Emails a code for a reservation that is still running. Registers nobody. */
async function sendCode(
  slug: unknown,
  id: string,
  email: string,
  limit: number,
  now: Date,
  answers?: VersionAnswers[]
) {
  const key = emailKey(email);
  const address = createHash('sha256').update(key).digest('hex');
  if (!(await withinLimit('checkout/email/' + address, limit, now))) throw tooMany();
  const mail = await capacityTransaction(async (tx): Promise<Mail> => {
    const event = await openEvent(tx, slug);
    const row = await findHold(tx, event.id, id);
    if (row?.confirmedAt) return conflict('This reservation was already used.');
    if (!row || row.releasedAt || row.expiredAt || row.expiresAt <= (await capacityNow(tx)))
      return conflict(expired);
    await validateHeldForms(tx, row, answers);
    return {
      eventId: event.id,
      subject: `Your code for ${event.name}`,
      text: `Your code to register for ${event.name} is ${emailCode(row.id, key)}.\n\nEnter it on the registration page to finish. If you did not ask for this, ignore this email.`
    };
  });
  await send(email, mail);
  return { status: 'verify' };
}

/** Without a code, sends one. With the right code, registers the person it was sent to. */
async function confirm(slug: unknown, body: unknown, limits: typeof checkoutLimits, now: Date) {
  const { requestId: id, code, answers, ...person } = input(confirmBody, body);
  if (!code) return sendCode(slug, id, person.email, limits.email, now, answers);
  if (!(await withinLimit('checkout/code/' + id.toLowerCase(), limits.code, now))) throw tooMany();
  const key = emailKey(person.email);
  const mail = await capacityTransaction(async (tx): Promise<Mail> => {
    const prior = await openEvent(tx, slug);
    const event = await lockCapacity(tx, prior.id);
    if (!event.publicCheckout || !['PUBLISHED', 'LIVE'].includes(event.status))
      return unavailable();
    const clock = await capacityNow(tx);
    const row = await findHold(tx, event.id, id);
    if (!row) return conflict(expired);
    const { ticket, ...held } = row;
    const expected = Buffer.from(emailCode(held.id, key));
    const given = Buffer.from(code);
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      invalid('That code is not right. Check the email and try again.');
    const mailFor = (ticketCode: string | null, ticketName = ticket.name) => ({
      eventId: event.id,
      subject: `Your ticket for ${event.name}`,
      text: ticketCode
        ? `You are registered for ${event.name}.\n\nTicket: ${ticketName}\nTicket code: ${ticketCode}\n\nKeep this email and show the code at the door.`
        : `Your ticket request for ${event.name} is waiting for approval.`
    });
    if (held.confirmedAt) {
      // A retry sends the same email again, to the same address only.
      const issued = held.issuanceId
        ? await tx.ticketIssuance.findUnique({
            where: { id: held.issuanceId },
            include: { attendee: { select: { emailKey: true } }, ticket: true }
          })
        : null;
      if (!issued || issued.attendee.emailKey !== key)
        return conflict('This reservation was already used.');
      return mailFor(issued.code, issued.ticket.name);
    }
    if (held.releasedAt || held.expiredAt || held.expiresAt <= clock) return conflict(expired);
    if (!openToVisitors(event, ticket)) return unavailable();
    await validateHeldForms(tx, held, answers);
    const { attendee, saved } = await submittedAttendee(tx, actor, person, source);
    const occupied = await tx.ticketIssuance.findFirst({
      where: { eventId: event.id, attendeeId: attendee.id, state: { in: ['PENDING', 'ISSUED'] } },
      include: { ticket: true }
    });
    if (occupied) {
      // Send what they already hold, and answer as for anyone else, so the page reveals nothing.
      await tx.ticketHold.update({
        where: { id: held.id },
        data: { confirmedAt: clock, issuanceId: occupied.id }
      });
      return mailFor(occupied.code, occupied.ticket.name);
    }
    const issued = await confirmHold(tx, actor, held, attendee, {
      complimentary: false,
      saved,
      answers,
      source
    });
    await queueStockAlerts(tx, event);
    return mailFor(issued.code);
  });
  await announceStock(mail.eventId, false);
  await send(person.email, mail);
  return { status: 'sent' };
}

function release(slug: unknown, body: unknown) {
  const data = input(releaseBody, body);
  return capacityTransaction(async (tx) => {
    const prior = await openEvent(tx, slug);
    const event = await lockCapacity(tx, prior.id);
    const row = await tx.ticketHold.findFirst({
      where: { eventId: event.id, requestId: data.requestId, source: 'PUBLIC' }
    });
    if (row && !row.confirmedAt) {
      await releaseHold(tx, row);
      await offerFreedPlaces(tx, event);
    }
    return { status: 'released' };
  });
}

/** Free registration by a visitor: hold a place, name who it is for, then prove the address. */
export async function checkout(
  slug: unknown,
  operation: unknown,
  body: unknown,
  request?: Request,
  limits = checkoutLimits
) {
  const now = new Date();
  const client = clientKey(request);
  const allowed = await withinLimit(
    'checkout/' + (client ?? 'local'),
    client ? limits.client : limits.shared,
    now
  );
  if (!allowed) throw tooMany();
  if (operation === 'hold') return hold(slug, body, client, limits.holds);
  if (operation === 'confirm') return confirm(slug, body, limits, now);
  if (operation === 'release') return release(slug, body);
  if (operation === 'forms') {
    const { requestId: id } = input(releaseBody, body);
    return capacityTransaction(async (tx) => {
      const event = await openEvent(tx, slug);
      const row = await findHold(tx, event.id, id);
      if (
        !row ||
        row.confirmedAt ||
        row.releasedAt ||
        row.expiredAt ||
        row.expiresAt <= (await capacityNow(tx))
      )
        return conflict(expired);
      return { items: await heldForms(tx, row) };
    });
  }
  return missing();
}
