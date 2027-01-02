import 'server-only';
import { capacityTransaction, lockCapacity } from '@/features/tickets/capacity';
import { z } from 'zod';
import type { Prisma } from '@prisma/expoos-client';
import { organizationId } from '@/features/workspace/model';
import {
  requireManager,
  workspaceSnapshot,
  workspaceTransaction,
  isoDate,
  audit,
  type Transaction
} from '@/features/workspace/data';
import { convertEventImage } from '@/features/workspace/event-media';
import { input, recordId } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { ImageResult } from '@/server/entrypoint-policy';
import {
  active,
  conflict,
  current,
  emailKey,
  entry,
  fields,
  includePerson,
  invalid,
  log,
  matches,
  missing,
  page,
  person,
  snapshot
} from './common';
import { register } from './registrations';
import { announceStock, queueStockAlerts } from '@/features/tickets/alerts';
import type { Directory, Fields, Profile, Registration } from './api';
import { requireCompany } from '@/features/companies/access';
import { escapePattern } from '@/features/companies/normalize';
import { registrationStatus } from './event-status';
const match = (value: string) => ({ contains: escapePattern(value), mode: 'insensitive' as const });
const sourceMatch = (value: string) => ({
  equals: escapePattern(value),
  mode: 'insensitive' as const
});

const term = z.string().trim().max(180).default('');
const filters = z.object({
  q: term,
  country: term,
  industry: term,
  tag: term,
  source: term,
  eventId: recordId.optional(),
  page,
  sort: z.enum(['name', 'createdAt', 'updatedAt', 'email']).default('name'),
  direction: z.enum(['asc', 'desc']).default('asc')
});
export function directoryQuery(query: unknown) {
  const f = input(filters, query);
  const where: Prisma.AttendeeWhereInput = {
    ...active,
    country: f.country ? match(f.country) : undefined,
    industry: f.industry ? match(f.industry) : undefined,
    tags: f.tag ? { has: f.tag } : undefined,
    AND: f.q
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => ({
        OR: [
          { firstName: match(word) },
          { lastName: match(word) },
          { company: match(word) },
          { email: match(word) },
          { phone: match(word) }
        ]
      })),
    registrations: f.eventId
      ? { some: { eventId: f.eventId, ...(f.source ? { source: sourceMatch(f.source) } : {}) } }
      : undefined,
    OR:
      f.source && !f.eventId
        ? [
            { source: sourceMatch(f.source) },
            { registrations: { some: { source: sourceMatch(f.source) } } }
          ]
        : undefined
  };
  const orderBy: Prisma.AttendeeOrderByWithRelationInput[] =
    f.sort === 'name'
      ? [{ firstName: f.direction }, { lastName: f.direction }]
      : [{ [f.sort]: f.direction }];
  return { where, orderBy: [...orderBy, { id: 'asc' as const }], skip: (f.page - 1) * 25 };
}
function events(tx: Transaction) {
  return tx.event.findMany({
    where: { organizationId },
    select: { id: true, name: true },
    orderBy: { name: 'asc' }
  });
}
export function listAttendees(
  userId: string,
  query: unknown,
  /** The dashboard's filter choices. They scan every profile, so a caller without them skips it. */
  filters = true
): Promise<Directory> {
  return workspaceSnapshot(async (tx) => {
    await requireManager(tx, userId);
    const args = directoryQuery(query);
    const rows = await tx.attendee.findMany({ ...args, take: 25, include: includePerson });
    const sources = filters ? await tx.attendee.groupBy({ by: ['source'], where: active }) : [];
    const registrations = filters
      ? await tx.attendeeRegistration.groupBy({ by: ['source'], where: { attendee: active } })
      : [];
    return {
      sources: [
        ...new Set([...sources, ...registrations].map((r) => r.source.toLowerCase()))
      ].toSorted(),
      items: rows.map(person),
      total: await tx.attendee.count({ where: args.where }),
      events: filters ? await events(tx) : []
    };
  });
}

/** A merged profile answers with the one that survived it. */
export function attendeeProfile(userId: string, query: unknown): Promise<Profile> {
  return workspaceSnapshot(async (tx) => {
    await requireManager(tx, userId);
    const { id } = input(z.object({ id: recordId }), query);
    const link = await tx.attendee.findFirst({
      where: { id, organizationId },
      select: { mergedIntoId: true }
    });
    const row = await tx.attendee.findFirst({
      where: { ...active, id: link?.mergedIntoId ?? id },
      include: includePerson
    });
    if (!row) return missing();
    const registrations = await tx.attendeeRegistration.findMany({
      where: { attendeeId: row.id },
      orderBy: { registeredAt: 'desc' },
      include: { event: { select: { startDate: true, endDate: true, timezone: true, name: true } } }
    });
    const entries = await tx.attendeeEntry.findMany({
      where: { attendeeId: row.id },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      select: { actor: true, text: true, at: true, kind: true }
    });
    const history = entries.map(({ at, ...e }) => ({ ...e, at: at.toISOString() }));
    const now = new Date();
    return {
      person: person(row),
      registrations: registrations.map(({ event, ...r }) => ({
        id: r.id,
        eventId: r.eventId,
        eventName: event.name,
        startDate: isoDate(event.startDate),
        status: registrationStatus(
          {
            cancelledAt: r.cancelledAt?.toISOString() ?? null,
            startDate: isoDate(event.startDate),
            endDate: isoDate(event.endDate),
            timezone: event.timezone
          },
          now
        ),
        registeredAt: r.registeredAt.toISOString(),
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
        source: r.source,
        answers: r.answers as Registration['answers'],
        snapshot: r.snapshot as Fields
      })),
      events: await events(tx),
      notes: history.filter((e) => e.kind === 'note'),
      activity: history.filter((e) => e.kind !== 'note')
    };
  });
}

export function readDirectory(userId: string, operation: string, query: unknown) {
  if (operation === 'list') return listAttendees(userId, query);
  if (operation === 'profile') return attendeeProfile(userId, query);
  return workspaceSnapshot(async (tx) => {
    await requireManager(tx, userId);
    if (operation === 'companies') {
      const { q } = input(z.object({ q: term }), query);
      return tx.company.findMany({
        where: { organizationId, archivedAt: null, name: match(q) },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
        take: 30
      });
    }
    if (operation !== 'photo') return missing();
    const { id, v } = input(z.object({ id: recordId, v: term }), query);
    const photo = await tx.attendeePhoto.findFirst({
      where: { attendeeId: id, attendee: active }
    });
    if (!photo) return missing();
    // A versioned address changes with the photo, so the browser may keep it.
    return new ImageResult(photo.data, Boolean(v));
  });
}
const revision = z.int().nonnegative();
const save = fields.extend({
  id: recordId.optional(),
  revision: revision.optional(),
  eventId: recordId.optional(),
  allowSimilar: z.boolean().optional(),
  removePhoto: z.boolean().optional()
});
export async function saveAttendee(userId: string, body: unknown) {
  await requireManager(getPrisma(), userId);
  let details = body;
  const form = body instanceof FormData ? body : null;
  if (form) {
    try {
      details = JSON.parse(String(form.get('details')));
    } catch {
      invalid('Invalid attendee details.');
    }
  }
  const { id, revision, eventId, allowSimilar, removePhoto, ...data } = input(save, details);
  if (id && eventId) invalid('Register for another event from the profile.');
  const photo = form?.get('photo') ? await convertEventImage(form.get('photo'), 'logo') : null;
  const result = await (eventId ? capacityTransaction : workspaceTransaction)(async (tx) => {
    const { user } = await requireManager(tx, userId);
    if (eventId) {
      const event = await tx.event.findFirst({ where: { id: eventId, organizationId } });
      if (!event) return missing();
      await lockCapacity(tx, eventId);
    }
    const prior = id ? await current(tx, id, revision ?? -1) : null;
    if (data.companyId) {
      const company = await requireCompany(
        tx,
        organizationId,
        data.companyId,
        prior?.companyId !== data.companyId
      );
      data.company = company.name;
    }
    const duplicates = await matches(tx, data, id);
    if (duplicates.exact || (!allowSimilar && duplicates.duplicates.length)) return duplicates;
    const key = emailKey(data.email);
    const changedEmail = prior && prior.emailKey !== key;
    if (prior) data.source = prior.source;
    if (changedEmail) data.consent = false;
    const values = { ...data, emailKey: key, verifiedAt: changedEmail ? null : prior?.verifiedAt };
    const row = prior
      ? await tx.attendee.update({
          where: { id: prior.id },
          data: { ...values, revision: { increment: 1 } }
        })
      : await tx.attendee.create({ data: { ...values, organizationId } });
    const attendeeId = row.id;
    if (photo)
      await tx.attendeePhoto.upsert({
        where: { attendeeId },
        create: { attendeeId, data: photo },
        update: { data: photo }
      });
    else if (removePhoto) await tx.attendeePhoto.deleteMany({ where: { attendeeId } });
    if (!prior || changedEmail || prior.consent !== data.consent)
      await tx.attendeeEntry.create({
        data: {
          attendeeId,
          ...entry(
            user,
            data.consent ? 'Marketing consent granted' : 'Marketing consent not granted',
            'consent',
            { email: data.email, consent: data.consent }
          )
        }
      });
    const changed = Object.keys(data).filter(
      (k) =>
        prior &&
        JSON.stringify(data[k as keyof typeof data]) !==
          JSON.stringify(prior[k as keyof typeof data])
    );
    if (photo || removePhoto) changed.push('photo');
    await log(
      tx,
      user,
      attendeeId,
      prior
        ? 'Updated profile' + (changed.length ? ' · ' + changed.join(', ') : '')
        : 'Created profile'
    );
    if (eventId) {
      await register(tx, user, eventId, row, data.source, []);
      await queueStockAlerts(tx, await tx.event.findUniqueOrThrow({ where: { id: eventId } }));
    }
    return { id: attendeeId };
  });
  if (eventId) await announceStock(eventId, false);
  return result;
}
export function addNote(userId: string, body: unknown) {
  const { id, text } = input(
    z.object({ id: recordId, text: z.string().trim().min(1).max(5000) }),
    body
  );
  return workspaceTransaction(async (tx) => {
    const { user } = await requireManager(tx, userId);
    if (!(await tx.attendee.count({ where: { ...active, id } }))) return missing();
    await tx.attendeeEntry.create({ data: { attendeeId: id, ...entry(user, text, 'note') } });
    await log(tx, user, id, 'Added an internal note');
    return { id };
  });
}
const choices = z.enum([
  'firstName',
  'lastName',
  'email',
  'phone',
  'country',
  'state',
  'city',
  'company',
  'companyId',
  'jobTitle',
  'industry',
  'socials',
  'photo'
]);
export function mergeAttendees(userId: string, body: unknown) {
  const { keepId, dropId, keepRevision, dropRevision, fromRight } = input(
    z.object({
      keepId: recordId,
      dropId: recordId,
      keepRevision: revision,
      dropRevision: revision,
      fromRight: z.array(choices)
    }),
    body
  );
  if (keepId === dropId) invalid('Choose two different profiles.');
  return capacityTransaction(async (tx) => {
    const { user } = await requireManager(tx, userId);
    const events = () =>
      tx.event.findMany({
        where: {
          organizationId,
          OR: [
            { registrations: { some: { attendeeId: { in: [keepId, dropId] } } } },
            { ticketIssuances: { some: { attendeeId: { in: [keepId, dropId] } } } }
          ]
        },
        orderBy: { id: 'asc' },
        select: { id: true }
      });
    const affected = await events();
    for (const event of affected) await lockCapacity(tx, event.id);
    await tx.$queryRaw`SELECT id FROM "Attendee" WHERE id IN (${keepId}, ${dropId}) ORDER BY id FOR UPDATE`;
    if (JSON.stringify(affected) !== JSON.stringify(await events()))
      conflict('Registrations changed during the merge. Try again.');
    const left = await current(tx, keepId, keepRevision),
      right = await current(tx, dropId, dropRevision);
    const source = fromRight.includes('email') ? right : left;
    if ([left, right].some((a) => a.verifiedAt && a.emailKey !== source.emailKey))
      conflict('The verified email must be retained. Different verified emails cannot be merged.');
    const activeEvents = await tx.attendeeRegistration.findMany({
      where: { attendeeId: { in: [keepId, dropId] }, cancelledAt: null },
      select: { eventId: true }
    });
    if (new Set(activeEvents.map((e) => e.eventId)).size !== activeEvents.length)
      conflict(
        'Both profiles have an active registration for the same event. Resolve it before merging.'
      );
    const data = snapshot(left);
    for (const key of fromRight) {
      if (key === 'photo' || key === 'companyId') continue;
      Object.assign(data, { [key]: right[key] });
      if (key === 'company') data.companyId = right.companyId;
    }
    data.tags = [...new Set([...left.tags, ...right.tags])];
    if (data.tags.length > 50) conflict('Reduce the combined tags to 50 before merging.');
    // Two active profiles never share an email, so neither consent covers the merged record.
    data.consent = false;
    await tx.attendee.updateMany({
      where: { mergedIntoId: dropId },
      data: { mergedIntoId: keepId }
    });
    await tx.attendee.update({
      where: { id: dropId },
      data: { mergedIntoId: keepId, revision: { increment: 1 } }
    });
    await tx.attendee.update({
      where: { id: keepId },
      data: {
        ...data,
        emailKey: source.emailKey,
        verifiedAt: source.verifiedAt,
        revision: { increment: 1 }
      }
    });
    const pending = await tx.ticketIssuance.findMany({
      where: { attendeeId: { in: [keepId, dropId] }, state: 'PENDING' },
      select: { id: true, attendeeId: true, eventId: true, credentialId: true }
    });
    const activeTicketEvents = new Set(
      (
        await tx.ticketIssuance.findMany({
          where: { attendeeId: { in: [keepId, dropId] }, state: 'ISSUED' },
          select: { eventId: true }
        })
      ).map((ticket) => ticket.eventId)
    );
    const keptPendingEvents = new Set(
      pending.filter((row) => row.attendeeId === keepId).map((row) => row.eventId)
    );
    const staleRequests = pending
      .filter((row) =>
        row.attendeeId === dropId
          ? Boolean(row.credentialId) ||
            keptPendingEvents.has(row.eventId) ||
            activeTicketEvents.has(row.eventId)
          : activeTicketEvents.has(row.eventId)
      )
      .map((row) => row.id);
    if (staleRequests.length)
      await tx.ticketIssuance.updateMany({
        where: { id: { in: staleRequests } },
        data: { state: 'STALE', reason: 'Attendee profile merged', decidedAt: new Date() }
      });
    await tx.ticketCredential.updateMany({
      where: { attendeeId: dropId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    await tx.ticketIssuance.updateMany({
      where: { attendeeId: dropId },
      data: { attendeeId: keepId }
    });
    await tx.attendeeRegistration.updateMany({
      where: { attendeeId: dropId },
      data: { attendeeId: keepId }
    });
    await tx.attendeeEntry.updateMany({
      where: { attendeeId: dropId },
      data: { attendeeId: keepId }
    });
    if (fromRight.includes('photo')) {
      await tx.attendeePhoto.deleteMany({ where: { attendeeId: keepId } });
      await tx.attendeePhoto.updateMany({
        where: { attendeeId: dropId },
        data: { attendeeId: keepId }
      });
    }
    await tx.attendeeEntry.createMany({
      data: [
        {
          attendeeId: keepId,
          ...entry(user, 'Merged profile ' + dropId, 'merge', {
            dropId,
            fromRight,
            previous: snapshot(left)
          })
        },
        {
          attendeeId: keepId,
          ...entry(user, 'Marketing consent not granted after merge', 'consent', {
            email: data.email,
            consent: false
          })
        }
      ]
    });
    await audit(tx, {
      actor: user,
      action: 'attendee.merge',
      targetId: keepId,
      details: { dropId, fromRight }
    });
    return { id: keepId };
  });
}
