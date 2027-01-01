import 'server-only';
import { z } from 'zod';
import type { Attendee, Prisma } from '@prisma/expoos-client';
import { internationalPhoneNumber } from '@/lib/phone-number';
import { recordId } from '@/features/workspace/validation';
import { organizationId } from '@/features/workspace/model';
import { audit, type Transaction } from '@/features/workspace/data';
import { OperationError } from '@/server/entrypoint-policy';
import type { Fields, Person } from './api';
const same = (s: string) => ({ equals: s, mode: 'insensitive' as const });

export const active = { organizationId, mergedIntoId: null };
export const label = z.string().trim().min(1).max(160);
const optional = z.string().trim().max(160).default('');
export const fields = z.object({
  firstName: label,
  lastName: optional,
  email: z.string().trim().max(254).pipe(z.email()),
  phone: optional
    .transform((v) => (v ? internationalPhoneNumber(v, '') : ''))
    .pipe(z.string({ error: 'Enter a phone number with its country code.' })),
  country: optional,
  state: optional,
  city: optional,
  company: optional,
  companyId: recordId.nullable().default(null),
  jobTitle: optional,
  industry: optional,
  socials: z
    .array(
      z
        .string()
        .trim()
        .max(1024)
        .pipe(z.url({ protocol: /^https?$/ }))
    )
    .max(20)
    .default([]),
  tags: z
    .array(z.string().trim().min(1).max(80))
    .max(50)
    .default([])
    .transform((v) => [...new Set(v)]),
  consent: z.boolean().default(false),
  source: label.default('Manual')
});
export const emailKey = (email: string) => email.trim().toLowerCase();
export function invalid(message: string): never {
  throw new OperationError(400, message);
}
export function missing(): never {
  throw new OperationError(404);
}
export function conflict(message = 'Record changed. Reload and try again.'): never {
  throw new OperationError(409, message);
}
export const page = z.coerce.number().int().min(1).max(1000000).default(1);
export const includePerson = {
  photo: { select: { attendeeId: true } },
  registrations: {
    take: 1,
    orderBy: { registeredAt: 'desc' },
    select: { event: { select: { name: true } } }
  }
} as const;
export function snapshot(a: Attendee): Fields {
  const {
    firstName,
    lastName,
    email,
    phone,
    country,
    state,
    city,
    company,
    companyId,
    jobTitle,
    industry,
    socials,
    tags,
    consent,
    source
  } = a;
  return {
    firstName,
    lastName,
    email,
    phone,
    country,
    state,
    city,
    company,
    companyId,
    jobTitle,
    industry,
    socials,
    tags,
    consent,
    source
  };
}
export function person(a: Prisma.AttendeeGetPayload<{ include: typeof includePerson }>): Person {
  return {
    ...snapshot(a),
    id: a.id,
    revision: a.revision,
    verified: !!a.verifiedAt,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    photo: a.photo ? '/api/attendees/photo?id=' + a.id + '&v=' + a.revision : null,
    lastEvent: a.registrations[0]?.event.name ?? null
  };
}
export type Actor = { id: string; name: string };
export function entry(
  actor: Actor,
  text: string,
  kind = 'activity',
  details?: Prisma.InputJsonObject
) {
  return { actor: actor.name, actorId: actor.id, kind, text, details };
}
export async function log(
  tx: Transaction,
  actor: Actor,
  id: string,
  text: string,
  details: Prisma.InputJsonObject = {},
  eventId?: string
) {
  await tx.attendeeEntry.create({
    data: { attendeeId: id, ...entry(actor, text, 'activity', details) }
  });
  await audit(tx, {
    actor,
    targetId: id,
    eventId,
    action: eventId ? 'attendee.registration' : 'attendee.changed',
    details: { operation: text }
  });
}
export async function current(tx: Transaction, id: string, revision: number) {
  const row = await tx.attendee.findFirst({ where: { ...active, id } });
  if (!row) return missing();
  if (row.revision !== revision) conflict();
  return row;
}
export async function matches(tx: Transaction, data: Fields, id?: string) {
  const where = { ...active, id: id ? { not: id } : undefined };
  const exact = await tx.attendee.findFirst({
    where: { ...where, emailKey: emailKey(data.email) },
    include: includePerson
  });
  if (exact) return { exact: true, duplicates: [person(exact)] };

  const similar = await tx.attendee.findMany({
    where: {
      ...where,
      OR: [
        ...(data.phone ? [{ phone: data.phone }] : []),
        ...(data.company
          ? [
              {
                firstName: same(data.firstName),
                lastName: same(data.lastName),
                company: same(data.company)
              }
            ]
          : [])
      ]
    },
    include: includePerson,
    take: 10
  });
  return { exact: false, duplicates: similar.map(person) };
}
