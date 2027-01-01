import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { eligibleOwners, requireOwners } from '@/features/deliverables/defaults';
import {
  audit,
  isoDate,
  workspaceSnapshot,
  workspaceTransaction,
  type Transaction
} from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { OperationError } from '@/server/entrypoint-policy';
import { requireCompanyEventAccess } from './access';

export const quantity = z.int().positive().max(1_000_000);
export const money = z
  .string()
  .regex(
    /^\d{1,15}(?:\.\d{1,3})?$/,
    'Enter a non-negative price with at most three decimal places.'
  );
export const version = z.object({ packageId: recordId, revision: z.int().nonnegative() });
const moveRow = version.extend({ position: z.int().nonnegative() });
const move = z
  .object({ source: moveRow, target: moveRow, catalogueVersion: z.string().length(64) })
  .strict();
function catalogueVersion(rows: { id: string; revision: number; position: number }[]) {
  return createHash('sha256')
    .update(JSON.stringify(rows.map(({ id, revision, position }) => [id, revision, position])))
    .digest('hex');
}
const label = z.string().trim().min(1).max(160);
const line = z.object({ label, quantity, unit: z.string().trim().max(60).default('') });
const lines = z.array(line).max(50, 'Use up to 50 lines in each list.');
const fields = z.object({
  name: label,
  description: z.string().trim().max(4000).default(''),
  price: money,
  currency: z.string().length(3),
  capacity: quantity.nullable(),
  benefits: lines,
  deliverables: z
    .array(
      line
        .extend({
          department: z.string().trim().max(160).nullish(),
          ownerId: recordId.nullish(),
          deadlineOffsetDays: z.int().min(-3650).max(3650).nullish(),
          deadline: z.iso
            .date()
            .nullish()
            .transform((v) => (v ? new Date(v) : null))
        })
        .refine((l) => !l.deadline || l.deadlineOffsetDays == null, 'Choose a date or an offset.')
    )
    .max(50)
});
const changedPackage = fields.extend(version.shape).strict();
// A new package takes the sender's requestId as its ID, so a retry cannot make a second one.
const newPackage = fields.extend({ requestId: recordId.optional() }).strict();

export const lineOrder = {
  orderBy: { position: 'asc' },
  select: {
    label: true,
    unit: true,
    quantity: true,
    deliverable: true,
    department: true,
    ownerId: true,
    deadline: true,
    deadlineOffsetDays: true
  }
} as const;

export async function packageStock(tx: Transaction, eventId: string, packageId?: string) {
  const totals = await tx.sponsorshipAssignment.groupBy({
    by: ['packageId'],
    where: { eventId, packageId, cancelledAt: null },
    _sum: { units: true }
  });
  return new Map(totals.map(({ packageId, _sum }) => [packageId, _sum.units ?? 0]));
}

export function listPackages(userId: string, eventId: string) {
  return workspaceSnapshot(async (tx) => {
    const { event, manager } = await requireCompanyEventAccess(tx, userId, eventId);
    const rows = await tx.sponsorshipPackage.findMany({
      where: { eventId },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { lines: lineOrder }
    });
    const stock = await packageStock(tx, eventId);
    return {
      currency: event.currency,
      catalogueVersion: catalogueVersion(rows),
      startDate: isoDate(event.startDate),
      members: manager ? await eligibleOwners(tx) : [],
      items: rows.map(({ lines, price, ...row }) => {
        const assigned = stock.get(row.id) ?? 0;
        const items = (tracked: boolean) =>
          lines
            .filter((l) => l.deliverable === tracked)
            .map(
              ({ label, quantity, unit, department, ownerId, deadline, deadlineOffsetDays }) => ({
                label,
                quantity,
                unit,
                ...(tracked
                  ? { department, ownerId, deadline: isoDate(deadline), deadlineOffsetDays }
                  : {})
              })
            );
        return {
          ...row,
          price: price.toFixed(),
          assigned,
          remaining: row.capacity === null ? null : row.capacity - assigned,
          benefits: items(false),
          deliverables: items(true)
        };
      })
    };
  });
}

export function stale(): never {
  throw new OperationError(409, 'Sponsorship details changed. Reload and try again.');
}

export function editPackages(userId: string, eventId: string, operation: string, body: unknown) {
  return workspaceTransaction(async (tx) => {
    const { manager, member, event } = await requireCompanyEventAccess(tx, userId, eventId);
    if (!manager) throw new OperationError(403);
    const packages = tx.sponsorshipPackage;
    const entry = { eventId, actor: member.user };
    if (operation === 'reorder-packages') {
      const current = await packages.findMany({
        where: { eventId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { id: true, revision: true, position: true }
      });
      const data = input(move, body);
      if (catalogueVersion(current) !== data.catalogueVersion) return stale();
      const source = current.find((row) => row.id === data.source.packageId);
      const target = current.find((row) => row.id === data.target.packageId);
      if (
        !source ||
        !target ||
        source.id === target.id ||
        source.position !== data.source.position ||
        target.position !== data.target.position ||
        source.revision !== data.source.revision ||
        target.revision !== data.target.revision
      )
        return stale();
      // Only positions change. A new revision would make open forms and sales proposals stale.
      const down = source.position < target.position;
      await packages.updateMany({
        where: {
          eventId,
          position: down
            ? { gt: source.position, lte: target.position }
            : { gte: target.position, lt: source.position }
        },
        data: { position: { increment: down ? -1 : 1 } }
      });
      await packages.update({ where: { id: source.id }, data: { position: target.position } });
      await audit(tx, { ...entry, action: 'package.reordered', targetId: eventId });
    } else {
      const data =
        operation === 'archive-package'
          ? input(version.extend({ archived: z.boolean() }), body)
          : typeof body === 'object' && body !== null && 'packageId' in body
            ? input(changedPackage, body)
            : input(newPackage, body);
      const requestId = 'requestId' in data ? data.requestId : undefined;
      const id = 'packageId' in data ? data.packageId : requestId;
      const previous = id ? await packages.findFirst({ where: { id, eventId } }) : null;
      if ('packageId' in data) {
        if (!previous) throw new OperationError(404);
        if (previous.revision !== data.revision) return stale();
      } else if (previous && previous.revision !== 0) {
        // Someone has changed the package since the first attempt made it.
        return stale();
      }
      if ('archived' in data) {
        if (!previous) throw new OperationError(404);
        if (!data.archived && previous.currency !== event.currency)
          throw new OperationError(
            409,
            'Update the price in the new event currency before restoring.'
          );
        await packages.update({
          where: { id: previous.id },
          data: { archived: data.archived, revision: { increment: 1 } }
        });
        await audit(tx, {
          ...entry,
          action: data.archived ? 'package.archived' : 'package.restored',
          targetId: previous.id,
          targetLabel: previous.name
        });
      } else {
        const { name, description, currency, price, capacity, benefits, deliverables } = data;
        if (currency !== event.currency) return stale();
        if (
          previous &&
          capacity !== null &&
          capacity < ((await packageStock(tx, eventId, previous.id)).get(previous.id) ?? 0)
        )
          throw new OperationError(
            409,
            'Capacity cannot be lower than the number of confirmed units.'
          );
        await requireOwners(tx, deliverables);
        const values = { name, description, currency, price, capacity };
        const create = [
          ...benefits.map((line, position) => ({ ...line, position, deliverable: false })),
          ...deliverables.map((line, position) => ({ ...line, position, deliverable: true }))
        ];
        const row = previous
          ? await packages.update({
              where: { id: previous.id },
              data: { ...values, revision: { increment: 1 }, lines: { deleteMany: {}, create } }
            })
          : await packages.create({
              data: {
                ...values,
                id: requestId,
                eventId,
                position: await packages.count({ where: { eventId } }),
                lines: { create }
              }
            });
        await audit(tx, {
          ...entry,
          action: previous ? 'package.updated' : 'package.created',
          targetId: row.id,
          targetLabel: name
        });
      }
    }
    return { saved: true };
  });
}
