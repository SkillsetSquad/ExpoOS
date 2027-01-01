import 'server-only';
import { z } from 'zod';
import type { Attendee } from '@prisma/expoos-client';
import {
  activeMembership,
  workspaceSnapshot,
  workspaceTransaction,
  type Transaction
} from '@/features/workspace/data';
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
  answers: Registration['answers']
) {
  const event = await tx.event.findFirst({
    where: { id: eventId, organizationId },
    select: { name: true }
  });
  if (!event) return missing();
  if (
    await tx.attendeeRegistration.count({ where: { eventId, attendeeId: a.id, cancelledAt: null } })
  )
    conflict('Already registered for this event.');
  const row = await tx.attendeeRegistration.create({
    data: { eventId, attendeeId: a.id, snapshot: snapshot(a), source, answers },
    select: { id: true }
  });
  await log(tx, actor, a.id, 'Registered for ' + event.name, { registrationId: row.id }, eventId);
  return row;
}
export function roster(userId: string, eventId: string, query: unknown): Promise<Roster> {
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
      include: { attendee: { select: { firstName: true, lastName: true, email: true } } }
    });
    return {
      manager,
      canManage,
      total: await tx.attendeeRegistration.count({ where }),
      items: rows.map((r) => {
        const { firstName, lastName, email } = r.attendee;
        const cancelledAt = r.cancelledAt?.toISOString() ?? null;
        const basic = { id: r.id, firstName, lastName, cancelledAt };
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
          ...(manager ? { attendeeId: r.attendeeId } : {})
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
  return workspaceTransaction(async (tx) => {
    const { manager, canManage, actor, event } = await access(tx, userId, eventId);
    if (!canManage) throw new OperationError(403);
    if (operation === 'cancel') {
      const { registrationId: id } = input(z.object({ registrationId: recordId }), body);
      const row = await tx.attendeeRegistration.findFirst({
        where: { eventId, id, attendee: active }
      });
      if (!row) return missing();
      if (row.cancelledAt) conflict('This registration has already been cancelled.');
      await tx.attendeeRegistration.update({ where: { id }, data: { cancelledAt: new Date() } });
      await log(
        tx,
        actor,
        row.attendeeId,
        'Cancelled registration for ' + event.name,
        { registrationId: id },
        eventId
      );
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
    return register(tx, actor, eventId, attendee, data.source, data.answers);
  });
}
