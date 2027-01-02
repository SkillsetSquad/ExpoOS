import 'server-only';
import { z } from 'zod';
import type { Attendee } from '@prisma/expoos-client';
import { activeMembership, workspaceSnapshot, type Transaction } from '@/features/workspace/data';
import { organizationId, managesWorkspace } from '@/features/workspace/model';
import { input, recordId } from '@/features/workspace/validation';
import { OperationError } from '@/server/entrypoint-policy';
import {
  active,
  conflict,
  current,
  emailKey,
  entry,
  fields,
  label,
  log,
  missing,
  page,
  snapshot,
  type Actor
} from './common';
import type { Registration, Roster } from './api';
import { announceStock, queueStockAlerts } from '@/features/tickets/alerts';
import {
  capacityNow,
  capacityTransaction,
  claimSeat,
  lockCapacity,
  releaseKept,
  type Entitlement
} from '@/features/tickets/capacity';
import { offerFreedPlaces } from '@/features/tickets/waitlist';
import { escapePattern } from '@/features/companies/normalize';

async function access(tx: Transaction, userId: string, eventId: string) {
  const member = await activeMembership(tx, userId);
  if (!member) return missing();
  const manager = managesWorkspace(member.role);
  const permissions = member.grants.filter((g) => g.eventId === eventId).map((g) => g.permission);
  const canManage = manager || permissions.includes('ATTENDEES');
  if (!canManage && !permissions.includes('CHECK_IN')) return missing();
  const event = await tx.event.findFirst({
    where: { id: eventId, organizationId },
    select: { name: true }
  });
  if (!event) return missing();
  return { manager, canManage, actor: member.user, event };
}
export async function register(
  tx: Transaction,
  actor: Actor,
  eventId: string,
  a: Attendee,
  source: string,
  answers: Registration['answers'],
  saved = snapshot(a),
  /** The ticket they are registering for, which decides the days and allocation they take. */
  ticket?: Entitlement
) {
  const event = await tx.event.findFirst({
    where: { id: eventId, organizationId },
    select: { name: true }
  });
  if (!event) return missing();
  await lockCapacity(tx, eventId);
  const [person] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Attendee" WHERE id = ${a.id} AND "mergedIntoId" IS NULL FOR UPDATE
  `;
  if (!person) conflict('This attendee profile changed. Reload before registering.');
  if (
    await tx.attendeeRegistration.count({ where: { eventId, attendeeId: a.id, cancelledAt: null } })
  )
    conflict('Already registered for this event.');
  // A place kept from their cancellation gives way to this registration.
  await releaseKept(tx, eventId, a.id);
  await claimSeat(tx, eventId, ticket);
  const row = await tx.attendeeRegistration.create({
    data: { eventId, attendeeId: a.id, snapshot: saved, source, answers },
    select: { id: true }
  });
  await log(tx, actor, a.id, 'Registered for ' + event.name, { registrationId: row.id }, eventId);
  return row;
}
export function roster(
  userId: string,
  eventId: string,
  query: unknown,
  /** Search only what was captured for this event, not the shared profile. */
  eventOnly = false
): Promise<Roster> {
  const args = input(z.object({ q: z.string().trim().max(160).default(''), page }), query);
  return workspaceSnapshot(async (tx) => {
    const { manager, canManage } = await access(tx, userId, eventId);
    const where = {
      eventId,
      attendee: active,
      AND: args.q
        .split(/\s+/)
        .filter(Boolean)
        .map((term) => {
          const contains = { contains: escapePattern(term), mode: 'insensitive' as const };
          if (eventOnly)
            return {
              OR: ['firstName', 'lastName', 'email'].map((field) => ({
                snapshot: {
                  path: [field],
                  string_contains: escapePattern(term),
                  mode: 'insensitive' as const
                }
              }))
            };
          return {
            OR: [
              { attendee: { firstName: contains } },
              { attendee: { lastName: contains } },
              ...(manager
                ? [{ attendee: { email: contains } }, { attendee: { phone: contains } }]
                : canManage
                  ? [
                      {
                        snapshot: {
                          path: ['email'],
                          string_contains: escapePattern(term),
                          mode: 'insensitive' as const
                        }
                      }
                    ]
                  : [])
            ]
          };
        })
    };
    const rows = await tx.attendeeRegistration.findMany({
      where,
      orderBy: [{ registeredAt: 'desc' }, { id: 'desc' }],
      take: 25,
      skip: (args.page - 1) * 25,
      include: {
        attendee: { select: { firstName: true, lastName: true, email: true } },
        tickets: {
          where: { state: 'ISSUED' },
          take: 1,
          select: { code: true, snapshot: true, ticket: { select: { name: true } } }
        }
      }
    });
    return {
      manager,
      canManage,
      total: await tx.attendeeRegistration.count({ where }),
      items: rows.map((r) => {
        const { firstName, lastName, email } = r.attendee;
        const cancelledAt = r.cancelledAt?.toISOString() ?? null;
        const issued = r.tickets[0];
        const savedName = (issued?.snapshot as { name?: string } | null)?.name;
        const basic = {
          id: r.id,
          firstName,
          lastName,
          cancelledAt,
          ...(issued
            ? {
                ticket: {
                  name: savedName ?? issued.ticket.name,
                  ...(canManage ? { code: issued.code } : {})
                }
              }
            : {})
        };
        if (!canManage) return basic;
        const saved = r.snapshot as unknown as ReturnType<typeof snapshot>;
        return {
          ...basic,
          email: manager ? email : saved.email,
          registeredAt: r.registeredAt.toISOString(),
          source: r.source,
          answers: r.answers as Registration['answers'],
          snapshot: manager
            ? saved
            : {
                firstName: saved.firstName,
                lastName: saved.lastName,
                email: saved.email,
                company: saved.company
              },
          attendeeId: r.attendeeId
        };
      })
    };
  });
}
const registerInput = z.object({
  id: recordId.optional(),
  revision: z.int().nonnegative().optional(),
  source: label.default('Manual'),
  answers: z
    .array(z.object({ question: label, answer: z.string().trim().max(3000) }))
    .max(50)
    .default([])
});
export function changeRegistration(
  userId: string,
  eventId: string,
  operation: string,
  body: unknown
) {
  const change = capacityTransaction(async (tx) => {
    await access(tx, userId, eventId);
    const locked = await lockCapacity(tx, eventId);
    const { manager, canManage, actor, event } = await access(tx, userId, eventId);
    if (!canManage) throw new OperationError(403);
    if (operation === 'cancel') {
      const { registrationId: id } = input(z.object({ registrationId: recordId }), body);
      const row = await tx.attendeeRegistration.findFirst({
        where: { eventId, id, attendee: active }
      });
      if (!row) return missing();
      if (row.cancelledAt) conflict('This registration has already been cancelled.');
      const now = await capacityNow(tx);
      const keep = locked.cancellationPolicy === 'KEEP';
      await tx.attendeeRegistration.update({
        where: { id },
        data: { cancelledAt: now, releasedAt: keep ? null : now }
      });
      await tx.ticketIssuance.updateMany({
        where: { registrationId: id, state: 'ISSUED' },
        data: {
          state: 'VOIDED',
          reason: 'Registration cancelled',
          decidedAt: now,
          holdsStock: keep
        }
      });
      await tx.ticketIssuance.updateMany({
        where: { eventId, attendeeId: row.attendeeId, state: 'PENDING' },
        data: { state: 'STALE', reason: 'Registration cancelled', decidedAt: now }
      });
      await log(
        tx,
        actor,
        row.attendeeId,
        'Cancelled registration for ' + event.name,
        { registrationId: id },
        eventId
      );
      await offerFreedPlaces(tx, locked);
      await queueStockAlerts(tx, locked);
      return { id };
    }
    if (operation !== 'register') return missing();
    const data = input(registerInput, body);
    let attendee: Attendee;
    if (data.id) {
      if (!manager) throw new OperationError(403);
      attendee = await current(tx, data.id, data.revision ?? -1);
    } else {
      const details = input(fields.pick({ firstName: true, lastName: true, email: true }), body);
      const key = emailKey(details.email);
      if (await tx.attendee.count({ where: { ...active, emailKey: key } }))
        conflict(
          'This email is already in use. Ask an administrator to register the existing profile.'
        );
      attendee = await tx.attendee.create({
        data: {
          ...details,
          organizationId,
          emailKey: key,
          source: data.source,
          tags: [],
          socials: [],
          entries: { create: entry(actor, 'Created during registration') }
        }
      });
    }
    const result = await register(tx, actor, eventId, attendee, data.source, data.answers);
    await queueStockAlerts(tx, locked);
    return result;
  });
  return change.then(async (result) => {
    await announceStock(eventId, false);
    return result;
  });
}

/**
 * The profile behind a submitted form, reusing a known email, and what to save on the
 * registration: only what was sent.
 */
export async function submittedAttendee(
  tx: Transaction,
  actor: Actor,
  details: { firstName: string; lastName: string; email: string },
  source: string
) {
  const key = emailKey(details.email);
  const attendee =
    (await tx.attendee.findFirst({ where: { ...active, emailKey: key } })) ??
    (await tx.attendee.create({
      data: {
        ...details,
        organizationId,
        emailKey: key,
        source,
        tags: [],
        socials: [],
        entries: { create: entry(actor, 'Created during registration') }
      }
    }));
  const saved = {
    ...snapshot(attendee),
    ...details,
    phone: '',
    country: '',
    state: '',
    city: '',
    company: '',
    companyId: null,
    jobTitle: '',
    industry: '',
    socials: [],
    tags: [],
    consent: false,
    source
  };
  return { attendee, saved };
}

const submission = registerInput
  .pick({ source: true, answers: true })
  .extend(fields.pick({ firstName: true, lastName: true, email: true }).shape);
/**
 * Registers whoever submitted a form, reusing their profile when the email is known. The
 * registration keeps only what was sent, so a caller limited to one event learns nothing about
 * a person from another.
 */
export function registerSubmission(userId: string, eventId: string, body: unknown) {
  const { source, answers, ...details } = input(submission, body);
  const change = capacityTransaction(async (tx) => {
    await access(tx, userId, eventId);
    const locked = await lockCapacity(tx, eventId);
    const { canManage, actor } = await access(tx, userId, eventId);
    if (!canManage) throw new OperationError(403);
    const { attendee, saved } = await submittedAttendee(tx, actor, details, source);
    const result = await register(tx, actor, eventId, attendee, source, answers, saved);
    await queueStockAlerts(tx, locked);
    return result;
  });
  return change.then(async (result) => {
    await announceStock(eventId, false);
    return result;
  });
}
