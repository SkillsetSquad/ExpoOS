import 'server-only';

import { salesDefaults } from '@/features/sales/defaults';

import { Prisma, type Event } from '@prisma/expoos-client';
import {
  assertHoldFootprints,
  capacityTransaction,
  keepWithinLimits,
  lockCapacity
} from '@/features/tickets/capacity';
import { OperationError } from '@/server/entrypoint-policy';
import {
  activeMembership,
  audit,
  editableEvents,
  isoDate,
  requireManager,
  workspaceTransaction,
  type Database,
  type Transaction
} from './data';
import { isPublishing, slugify, type ImageKind } from './event-types';
import { managesWorkspace, organizationId } from './model';
import { eventSchema, input } from './validation';

/** The member and event, if this account may edit it. */
export async function requireEventEditor(db: Database, userId: string, id: string) {
  const member = await activeMembership(db, userId);
  if (!member) throw new OperationError(403);
  const previous = await db.event.findFirst({ where: { id, ...editableEvents(member) } });
  if (!previous) throw new OperationError(404);
  return { member, previous };
}

/** The editable values of an event, in the shape the audit log stores. */
function eventFields(event: Event) {
  return {
    name: event.name,
    slug: event.slug,
    status: event.status,
    currency: event.currency,
    timezone: event.timezone,
    country: event.country,
    city: event.city,
    venue: event.venue,
    expectedAttendance: event.expectedAttendance,
    managerId: event.managerId,
    startDate: isoDate(event.startDate),
    endDate: isoDate(event.endDate),
    revenueTarget: event.revenueTarget?.toFixed() ?? null,
    expenseBudget: event.expenseBudget?.toFixed() ?? null
  };
}

type EventFields = ReturnType<typeof eventFields>;

function changedKeys(before: EventFields, after: EventFields) {
  return (Object.keys(after) as (keyof EventFields)[]).filter((key) => before[key] !== after[key]);
}

/** Picks the given fields for the audit log, naming the manager instead of storing an ID. */
async function auditValues(tx: Transaction, fields: EventFields, keys: (keyof EventFields)[]) {
  const values: Record<string, string | number | null> = {};
  for (const key of keys) {
    if (key !== 'managerId') values[key] = fields[key];
    else if (!fields.managerId) values.manager = null;
    else {
      const manager = await tx.membership.findUnique({
        where: { id: fields.managerId },
        select: { user: { select: { name: true } } }
      });
      values.manager = manager?.user.name ?? null;
    }
  }
  return values;
}

async function requireActiveMember(tx: Transaction, id: string) {
  // Waits for a removal in progress, which an edit under read committed would otherwise miss.
  await tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${id} FOR SHARE`;
  const member = await tx.membership.findFirst({
    where: { organizationId, id, removedAt: null, user: { disabled: false } },
    select: { id: true }
  });
  if (!member) throw new OperationError(400, 'Choose an active team member.');
}

/** A requested slug must be free. A generated one gets a number added until it is. */
async function availableSlug(tx: Transaction, name: string, requested?: string, previous?: Event) {
  const base = requested ?? previous?.slug ?? slugify(name);
  if (previous?.slug === base) return base;
  if (previous?.everPublished)
    throw new OperationError(409, 'The slug is locked after publication.');
  const rows = await tx.event.findMany({
    where: { slug: { startsWith: base } },
    select: { slug: true }
  });
  const used = new Set(rows.map((row) => row.slug));
  if (requested && used.has(base))
    throw new OperationError(409, 'That slug is already used. Choose another.');
  let candidate = base;
  for (let i = 2; used.has(candidate); i++) candidate = base + '-' + i;
  return candidate;
}

// Both keep "not sent" (undefined) apart from "cleared" (null).
function decimal(value: string | null | undefined) {
  return typeof value === 'string' ? new Prisma.Decimal(value) : value;
}

function date(value: string | null) {
  return value ? new Date(value) : null;
}

function savedResult(event: Event) {
  return {
    id: event.id,
    revision: event.revision,
    slug: event.slug,
    revenueTarget: event.revenueTarget?.toFixed() ?? null,
    expenseBudget: event.expenseBudget?.toFixed() ?? null
  };
}

export async function saveEvent(
  userId: string,
  body: unknown,
  id?: string,
  initialImages: { kind: ImageKind; data: Uint8Array<ArrayBuffer> }[] = []
) {
  const { revision, slug, startDate, endDate, revenueTarget, expenseBudget, ...fields } = input(
    eventSchema,
    body
  );
  return (id ? capacityTransaction : workspaceTransaction)(async (tx) => {
    const { member, previous } = id
      ? await requireEventEditor(tx, userId, id).then(async () => {
          await lockCapacity(tx, id);
          return requireEventEditor(tx, userId, id);
        })
      : { member: await requireManager(tx, userId), previous: undefined };
    if (previous && previous.revision !== revision)
      throw new OperationError(409, 'Event settings changed. Reload before editing.');
    const status = fields.status ?? previous?.status ?? 'DRAFT';
    if (isPublishing(status) && !startDate)
      throw new OperationError(400, 'Dates are required to publish or go live.');
    if (fields.managerId !== undefined && fields.managerId !== previous?.managerId) {
      if (!managesWorkspace(member.role)) throw new OperationError(403);
      if (fields.managerId) await requireActiveMember(tx, fields.managerId);
    }
    const data = {
      ...fields,
      status,
      everPublished: isPublishing(status) || !!previous?.everPublished,
      slug: await availableSlug(tx, fields.name, slug, previous),
      currency: fields.currency ?? previous?.currency ?? member.organization.currency,
      timezone: fields.timezone ?? previous?.timezone ?? member.organization.timezone,
      startDate: date(startDate),
      endDate: date(endDate),
      revenueTarget: decimal(revenueTarget),
      expenseBudget: decimal(expenseBudget)
    };

    const entry = (event: Event) => ({
      actor: member.user,
      eventId: event.id,
      targetId: event.id,
      targetLabel: event.name
    });

    if (!previous) {
      const created = await tx.event.create({
        data: {
          organizationId,
          ...data,
          ...salesDefaults,
          ...(initialImages.length ? { images: { create: initialImages } } : {})
        }
      });
      const after = eventFields(created);
      await audit(tx, {
        ...entry(created),
        action: 'event.created',
        details: {
          after: await auditValues(tx, after, Object.keys(after) as (keyof EventFields)[]),
          ...Object.fromEntries(initialImages.map(({ kind }) => [kind, 'Uploaded']))
        }
      });
      return savedResult(created);
    }

    const sent = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined)
    );
    const before = eventFields(previous);
    const after = eventFields({ ...previous, ...sent });
    const changed = changedKeys(before, after);
    // Saving without changes must not invalidate other editors' revisions or fill the audit log.
    if (!changed.length) return savedResult(previous);
    if (
      data.currency !== previous.currency &&
      (await tx.sponsorshipPackage.count({ where: { eventId: previous.id, archived: false } }))
    )
      throw new OperationError(
        409,
        'Archive active sponsorship packages before changing the event currency.'
      );
    const saved = await keepWithinLimits(tx, previous.id, async () => {
      const updated = await tx.event.update({
        where: { id: previous.id },
        data: { ...data, revision: { increment: 1 } }
      });
      if (before.startDate !== after.startDate || before.endDate !== after.endDate)
        await assertHoldFootprints(tx, updated);
      return updated;
    });
    await audit(tx, {
      ...entry(saved),
      action: 'event.updated',
      details: {
        before: await auditValues(tx, before, changed),
        after: await auditValues(tx, after, changed)
      }
    });
    return savedResult(saved);
  });
}
