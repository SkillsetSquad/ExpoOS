import 'server-only';
import { z } from 'zod';
import type { TicketType } from '@prisma/expoos-client';
import { conflict, invalid, label, missing } from '@/features/attendees/common';
import { isoDate } from '@/features/workspace/data';
import { currencies, input, recordId } from '@/features/workspace/validation';
import { eventLocal, thousandths } from '@/features/sales/values';
import { requireTicketPermission, ticketAudit, type TicketContext } from './access';
import { statusLabels, type TicketForm } from './api';
import {
  assertHoldFootprints,
  capacityNow,
  heldCount,
  issuedCount,
  keepWithinLimits,
  lockCapacity
} from './capacity';
import { releaseKeptPlaces, removeAllocation, saveAllocation, saveCapacity } from './settings';

export const requestKey = z.string().regex(/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/i);
const revision = z.number().int().nonnegative();
const integer = z.number().int().min(0).max(2147483647);
const shortDate = z.union([z.literal(''), z.iso.date()]);
export const ticketWallTime = z.union([
  z.literal(''),
  z.iso.datetime({ local: true, precision: -1 }).refine((value) => !value.endsWith('Z'))
]);
const decimal = z
  .string()
  .regex(/^\d{1,15}(?:\.\d{1,3})?$/, 'Enter a non-negative amount with up to three decimals.');
const paragraph = z.string().trim().max(8000);

const form = z.object({
  id: recordId.optional(),
  revision: revision.optional(),
  requestId: requestKey.optional(),
  timezone: z.string().optional(),
  categoryId: recordId.nullable(),
  allocationId: recordId.nullable(),
  name: label,
  description: paragraph,
  colour: z.string().regex(/^#[\da-fA-F]{6}$/, 'Choose a ticket colour.'),
  pricing: z.enum(['FREE', 'PAID']),
  price: decimal,
  currency: z
    .string()
    .refine((value) => currencies.includes(value), 'Choose a supported currency.'),
  taxMode: z.enum(['NONE', 'INCLUSIVE', 'EXCLUSIVE']),
  taxLabel: z.string().trim().max(80),
  taxRate: z.union([decimal, z.literal('')]),
  inventory: integer,
  minPurchase: integer.min(1),
  maxPurchase: integer.min(1),
  maxPerAttendee: integer.min(1),
  salesStart: ticketWallTime,
  salesEnd: ticketWallTime,
  validFrom: shortDate,
  validThrough: shortDate,
  benefits: paragraph,
  terms: paragraph,
  cancellationPolicy: paragraph,
  approvalRequired: z.boolean(),
  transferEligible: z.boolean(),
  waitlistEligible: z.boolean(),
  visibility: z.enum(['PUBLIC', 'HIDDEN', 'INVITE_ONLY', 'ACCESS_CODE', 'INTERNAL']),
  control: z.enum(['DRAFT', 'OPEN', 'PAUSED'])
});

export function ticketForm(type: TicketType, timezone: string): TicketForm {
  const local = (value: Date | null) => (value ? eventLocal(value.toISOString(), timezone) : '');
  return {
    categoryId: type.categoryId,
    allocationId: type.allocationId,
    name: type.name,
    description: type.description,
    colour: type.colour,
    pricing: type.pricing,
    price: type.price.toString(),
    currency: type.currency,
    taxMode: type.taxMode,
    taxLabel: type.taxLabel,
    taxRate: type.taxRate.toString(),
    inventory: type.inventory,
    minPurchase: type.minPurchase,
    maxPurchase: type.maxPurchase,
    maxPerAttendee: type.maxPerAttendee,
    salesStart: local(type.salesStart),
    salesEnd: local(type.salesEnd),
    validFrom: isoDate(type.validFrom) ?? '',
    validThrough: isoDate(type.validThrough) ?? '',
    benefits: type.benefits,
    terms: type.terms,
    cancellationPolicy: type.cancellationPolicy,
    approvalRequired: type.approvalRequired,
    transferEligible: type.transferEligible,
    waitlistEligible: type.waitlistEligible,
    visibility: type.visibility,
    control: type.control === 'ARCHIVED' ? 'PAUSED' : type.control
  };
}

export async function findTicket({ tx, event }: TicketContext, id: string) {
  const ticket = await tx.ticketType.findFirst({ where: { id, eventId: event.id } });
  return ticket ?? missing();
}

export async function resolveWallTime({ tx, event }: TicketContext, local: string) {
  if (!local) return null;
  const [row] = await tx.$queryRaw<{ instant: Date; valid: boolean }[]>`
    SELECT wall AT TIME ZONE ${event.timezone} AS instant,
           ((wall AT TIME ZONE ${event.timezone}) AT TIME ZONE ${event.timezone}) = wall AS valid
    FROM (SELECT ${local}::timestamp AS wall) input`;
  if (!row?.valid) invalid('This sales time does not exist in the event timezone.');
  return row.instant;
}

async function saveTicket(ctx: TicketContext, body: unknown) {
  const { tx, event } = ctx;
  const { id, revision, requestId, timezone, ...fields } = input(form, body);
  const createPayload = {
    ...fields,
    colour: fields.colour.toLowerCase(),
    price: thousandths(fields.price).toString(),
    taxLabel: fields.taxMode === 'NONE' ? '' : fields.taxLabel,
    taxRate:
      fields.taxMode === 'NONE'
        ? '0'
        : fields.taxRate === ''
          ? ''
          : thousandths(fields.taxRate).toString(),
    timezone: fields.salesStart || fields.salesEnd ? timezone : null
  };
  const prior = id ? await findTicket(ctx, id) : null;
  if (prior && (prior.revision !== revision || prior.control === 'ARCHIVED'))
    conflict('The ticket type changed or was archived. Close this form and open it again.');
  if (!id && !requestId) invalid('Missing request ID.');
  if (!id && requestId) {
    const created = await tx.ticketType.findUnique({
      where: { eventId_requestId: { eventId: event.id, requestId } },
      select: { id: true, createPayload: true }
    });
    if (created) {
      if (
        !created.createPayload ||
        Object.entries(createPayload).some(
          // A field added since the ticket was created is absent, which means null.
          ([key, value]) =>
            ((created.createPayload as Record<string, unknown>)[key] ?? null) !== value
        )
      )
        conflict(
          'This request was already saved with different details. Refresh and edit the saved ticket.'
        );
      return { id: created.id };
    }
  }

  if ((fields.salesStart || fields.salesEnd) && timezone !== event.timezone)
    conflict('The event timezone changed. Refresh the form before saving.');

  if ((fields.pricing === 'FREE') !== (thousandths(fields.price) === BigInt(0)))
    invalid('Free tickets must cost zero and paid tickets must have a positive price.');
  const digits = Math.min(
    3,
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency: fields.currency
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
  if ((fields.price.split('.')[1] ?? '').replace(/0+$/, '').length > digits)
    invalid('Use the correct decimal precision for the ticket currency.');
  if (fields.minPurchase > fields.maxPurchase)
    invalid('Minimum purchase cannot exceed maximum purchase.');
  if (fields.validFrom && fields.validThrough && fields.validFrom > fields.validThrough)
    invalid('Ticket validity must end on or after its start.');
  if (
    fields.taxMode !== 'NONE' &&
    (!fields.taxLabel || !fields.taxRate || Number(fields.taxRate) > 100)
  )
    invalid('Enter a tax name and a rate from 0 to 100.');
  if (
    prior &&
    fields.inventory <
      (await issuedCount(tx, prior.id)) + (await heldCount(tx, prior.id, await capacityNow(tx)))
  )
    conflict('Inventory cannot be lower than tickets already issued or reserved.');
  if (
    fields.allocationId &&
    !(await tx.capacityAllocation.findFirst({
      where: { id: fields.allocationId, eventId: event.id },
      select: { id: true }
    }))
  )
    invalid('Choose an allocation of this event.');
  if (
    fields.categoryId &&
    !(await tx.ticketCategory.findFirst({
      where: { id: fields.categoryId, eventId: event.id },
      select: { id: true }
    }))
  )
    invalid('Choose a category in this event.');
  const salesStart = await resolveWallTime(ctx, fields.salesStart);
  const salesEnd = await resolveWallTime(ctx, fields.salesEnd);
  if (salesStart && salesEnd && salesStart >= salesEnd)
    invalid('Sales end must follow sales start.');
  const data = {
    ...fields,
    salesStart,
    salesEnd,
    validFrom: fields.validFrom ? new Date(fields.validFrom) : null,
    validThrough: fields.validThrough ? new Date(fields.validThrough) : null,
    taxLabel: fields.taxMode === 'NONE' ? '' : fields.taxLabel,
    taxRate: fields.taxMode === 'NONE' ? '0' : fields.taxRate
  };
  if (prior && fields.visibility !== prior.visibility) {
    await tx.ticketIssuance.updateMany({
      where: { ticketId: prior.id, state: 'PENDING', credential: { is: { revokedAt: null } } },
      data: { state: 'STALE', reason: 'The invitation was revoked.', decidedAt: new Date() }
    });
    await tx.ticketCredential.updateMany({
      where: { ticketId: prior.id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }
  const saved = prior
    ? await keepWithinLimits(tx, event.id, async () => {
        const updated = await tx.ticketType.update({
          where: { id: prior.id },
          data: { ...data, revision: { increment: 1 } }
        });
        await assertHoldFootprints(tx, event, prior.id);
        return updated;
      })
    : await tx.ticketType.create({
        data: { ...data, eventId: event.id, requestId: requestId!, createPayload }
      });
  await ticketAudit(
    ctx,
    prior ? 'Updated ticket type' : 'Created ticket type',
    saved.id,
    saved.name
  );
  return { id: saved.id };
}

async function updateState(ctx: TicketContext, body: unknown) {
  const { tx } = ctx;
  const data = input(
    z.object({ id: recordId, revision, control: z.enum(['OPEN', 'PAUSED', 'ARCHIVED']) }),
    body
  );
  const type = await findTicket(ctx, data.id);
  if (type.revision !== data.revision || type.control === 'ARCHIVED') conflict();
  await lockCapacity(tx, ctx.event.id);
  await tx.ticketType.update({
    where: { id: type.id },
    data: { control: data.control, revision: { increment: 1 } }
  });
  if (data.control === 'ARCHIVED') {
    const now = await capacityNow(tx);
    await tx.ticketHold.updateMany({
      where: {
        ticketId: type.id,
        confirmedAt: null,
        releasedAt: null,
        expiredAt: null,
        expiresAt: { gt: now }
      },
      data: { releasedAt: now }
    });
    await tx.ticketCredential.updateMany({
      where: { ticketId: type.id, revokedAt: null },
      data: { revokedAt: now }
    });
    await tx.ticketIssuance.updateMany({
      where: { ticketId: type.id, state: 'PENDING' },
      data: { state: 'STALE', reason: 'Ticket type archived', decidedAt: now }
    });
  }
  await ticketAudit(
    ctx,
    'Ticket state set to ' + (data.control === 'OPEN' ? 'Open' : statusLabels[data.control]),
    type.id,
    type.name
  );
  return { id: type.id };
}

export async function catalogueOperation(ctx: TicketContext, operation: string, body: unknown) {
  requireTicketPermission(ctx.canConfigure);
  const { tx, event } = ctx;
  if (operation === 'save') return saveTicket(ctx, body);
  if (operation === 'state') return updateState(ctx, body);
  if (operation === 'capacity') return saveCapacity(ctx, body);
  if (operation === 'allocation') return saveAllocation(ctx, body);
  if (operation === 'remove-allocation') return removeAllocation(ctx, body);
  if (operation === 'release-kept') return releaseKeptPlaces(ctx);
  const scope = { eventId: event.id };
  if (operation === 'category') {
    const { id, name } = input(z.object({ id: recordId.optional(), name: label }), body);
    const categories = await tx.ticketCategory.findMany({ where: scope });
    const prior = id ? (categories.find((row) => row.id === id) ?? missing()) : null;
    if (categories.some((row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase()))
      conflict('A category with this name already exists.');
    const category = prior
      ? await tx.ticketCategory.update({ where: { id: prior.id }, data: { name } })
      : await tx.ticketCategory.create({
          data: {
            ...scope,
            name,
            position: Math.max(-1, ...categories.map((row) => row.position)) + 1
          }
        });
    await ticketAudit(
      ctx,
      prior ? 'Renamed ticket category' : 'Created ticket category',
      category.id,
      category.name
    );
    return { id: category.id };
  }
  if (operation === 'remove-category') {
    const { id } = input(z.object({ id: recordId }), body);
    const category = await tx.ticketCategory.findFirst({ where: { ...scope, id } });
    if (!category) return missing();
    await tx.ticketType.updateMany({
      where: { categoryId: id },
      data: { categoryId: null, revision: { increment: 1 } }
    });
    await tx.ticketCategory.delete({ where: { id } });
    await ticketAudit(ctx, 'Removed ticket category', id, category.name);
    return { id };
  }
  if (operation === 'reorder-categories') {
    const { ids } = input(z.object({ ids: z.array(recordId) }), body);
    const categories = await tx.ticketCategory.findMany({ where: scope, select: { id: true } });
    if (
      categories.length !== ids.length ||
      new Set(ids).size !== ids.length ||
      categories.some((category) => !ids.includes(category.id))
    )
      conflict('The category list changed. Reload and try again.');
    for (const [position, id] of ids.entries())
      await tx.ticketCategory.update({ where: { id }, data: { position } });
    await ticketAudit(ctx, 'Reordered ticket categories', event.id, event.name);
    return { id: event.id };
  }
  return missing();
}
