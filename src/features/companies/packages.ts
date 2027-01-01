import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { audit, workspaceTransaction, type Transaction } from '@/features/workspace/data';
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
const lines = z.array(z.object({ label, quantity, unit: z.string().trim().max(60).default('') }));
const fields = z.object({
  name: label,
  description: z.string().trim().max(4000).default(''),
  price: money,
  currency: z.string().length(3),
  capacity: quantity.nullable(),
  benefits: lines,
  deliverables: lines
});
const save = z.union([fields.extend(version.shape).strict(), fields.strict()]);

export const lineOrder = {
  orderBy: { position: 'asc' },
  select: { label: true, unit: true, quantity: true, deliverable: true }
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
  return workspaceTransaction(async (tx) => {
    const { event } = await requireCompanyEventAccess(tx, userId, eventId);
    const rows = await tx.sponsorshipPackage.findMany({
      where: { eventId },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      include: { lines: lineOrder }
    });
    const stock = await packageStock(tx, eventId);
    return {
      currency: event.currency,
      catalogueVersion: catalogueVersion(rows),
      items: rows.map(({ lines, price, ...row }) => {
        const assigned = stock.get(row.id) ?? 0;
        const items = (tracked: boolean) =>
          lines
            .filter((l) => l.deliverable === tracked)
            .map(({ label, quantity, unit }) => ({ label, quantity, unit }));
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
      if (typeof body === 'object' && body !== null && 'source' in body) {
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
        const down = source.position < target.position;
        await packages.updateMany({
          where: {
            eventId,
            position: down
              ? { gt: source.position, lte: target.position }
              : { gte: target.position, lt: source.position }
          },
          data: { position: { increment: down ? -1 : 1 }, revision: { increment: 1 } }
        });
        await packages.update({
          where: { id: source.id },
          data: { position: target.position, revision: { increment: 1 } }
        });
      } else {
        const { items } = input(z.object({ items: z.array(version) }), body);
        const index = new Map(current.map((row) => [row.id, row]));
        if (index.size !== items.length) return stale();
        for (const [position, { packageId, revision }] of items.entries()) {
          const row = index.get(packageId);
          if (!row || row.revision !== revision) return stale();
          index.delete(packageId);
          if (row.position !== position)
            await packages.update({
              where: { id: row.id },
              data: { position, revision: { increment: 1 } }
            });
        }
      }
      await audit(tx, { ...entry, action: 'package.reordered', targetId: eventId });
    } else {
      const data =
        operation === 'archive-package'
          ? input(version.extend({ archived: z.boolean() }), body)
          : input(save, body);
      const previous =
        'packageId' in data
          ? await packages.findFirst({ where: { id: data.packageId, eventId } })
          : null;
      if ('packageId' in data) {
        if (!previous) throw new OperationError(404);
        if (previous.revision !== data.revision) return stale();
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
