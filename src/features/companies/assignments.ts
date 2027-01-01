import 'server-only';
import { Prisma } from '@prisma/expoos-client';
import { z } from 'zod';
import { deliverySnapshot } from '@/features/deliverables/defaults';
import {
  audit,
  workspaceSnapshot,
  workspaceTransaction,
  type Transaction
} from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { OperationError } from '@/server/entrypoint-policy';
import { requireCompany, requireCompanyEventAccess } from './access';
import { requireParticipation } from './participation';
import { lineOrder, money, packageStock, quantity, stale, version } from './packages';

// Decimal(18,3) times up to one million units can exceed the default precision.
const AgreementTotal = Prisma.Decimal.clone({ precision: 25 });
const confirm = version.extend({
  companyId: recordId,
  units: quantity,
  unitPrice: money,
  requestId: z.uuid()
});
const assignment = z.object({ assignmentId: recordId, revision: z.int().nonnegative() });
const delivery = assignment.extend({ deliverableId: recordId, completed: z.int().nonnegative() });

export function listAssignments(userId: string, eventId: string, companyId: string) {
  return workspaceSnapshot(async (tx) => {
    const { member } = await requireCompanyEventAccess(tx, userId, eventId);
    await requireCompany(tx, member.organizationId, companyId);
    await requireParticipation(tx, companyId, eventId);
    const rows = await tx.sponsorshipAssignment.findMany({
      where: { companyId, eventId },
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
      include: {
        package: { select: { archived: true } },
        deliverables: { orderBy: { position: 'asc' } }
      }
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        packageId: row.packageId,
        name: row.name,
        description: row.description,
        currency: row.currency,
        units: row.units,
        price: row.price.toFixed(),
        unitPrice: row.unitPrice.toFixed(),
        total: new AgreementTotal(row.unitPrice).mul(row.units).toFixed(),
        archived: row.package.archived,
        revision: row.revision,
        confirmedAt: row.confirmedAt,
        cancelledAt: row.cancelledAt,
        benefits: row.benefits,
        deliverables: row.deliverables.map(
          ({ id, label, unit, quantity, completed, department, deadline }) => ({
            department,
            deadline: deadline?.toISOString().slice(0, 10) ?? null,
            id,
            label,
            unit,
            quantity: Number(quantity),
            completed: Number(completed)
          })
        )
      }))
    };
  });
}

export function assignPackage(userId: string, eventId: string, body: unknown) {
  return workspaceTransaction(async (tx) => {
    await confirmAgreement(tx, userId, eventId, body);
    return { saved: true };
  });
}

export async function confirmAgreement(
  tx: Transaction,
  userId: string,
  eventId: string,
  body: unknown
) {
  const { companyId, packageId, revision, units, unitPrice, requestId } = input(confirm, body);

  const { manager, member, event } = await requireCompanyEventAccess(tx, userId, eventId);
  if (!manager) throw new OperationError(403);
  const key = { companyId, eventId, requestId };
  const prior = await tx.sponsorshipAssignment.findUnique({
    where: { companyId_eventId_requestId: key }
  });
  if (prior) {
    if (
      prior.packageId !== packageId ||
      prior.packageRevision !== revision ||
      prior.units !== units ||
      !prior.unitPrice.equals(unitPrice)
    )
      return stale();
    return prior.id;
  }
  await requireCompany(tx, member.organizationId, companyId, true);
  await requireParticipation(tx, companyId, eventId);
  const offer = await tx.sponsorshipPackage.findFirst({
    where: { eventId, id: packageId },
    include: { lines: lineOrder }
  });
  if (!offer) throw new OperationError(404);
  if (offer.archived || offer.revision !== revision || offer.currency !== event.currency)
    return stale();
  if (offer.capacity !== null) {
    const remaining =
      offer.capacity - ((await packageStock(tx, eventId, packageId)).get(packageId) ?? 0);
    if (units > remaining)
      throw new OperationError(
        409,
        `Only ${remaining} of ${offer.capacity} units remaining. Reload availability.`
      );
  }
  const { name, description, price, currency } = offer;
  const scaled = offer.lines.map(({ quantity, ...line }) => ({
    ...line,
    quantity: quantity * units
  }));
  const row = await tx.sponsorshipAssignment.create({
    data: {
      ...key,
      packageId,
      packageRevision: revision,
      units,
      unitPrice,
      name,
      description,
      price,
      currency,
      benefits: scaled
        .filter((l) => !l.deliverable)
        .map(({ label, quantity, unit }) => ({ label, quantity, unit })),
      deliverables: {
        create: await deliverySnapshot(
          tx,
          scaled.filter((l) => l.deliverable),
          event.startDate,
          member.user
        )
      }
    }
  });
  await audit(tx, {
    actor: member.user,
    eventId,
    targetId: companyId,
    targetLabel: name,
    action: 'company.package_assigned',
    details: { assignmentId: row.id, packageId, units }
  });
  return row.id;
}

/** Releases the units and freezes delivery progress. The caller checks who may do this. */
export async function cancelAgreement(
  tx: Transaction,
  actor: { id: string; name: string; email: string },
  { id, eventId, companyId, name }: { id: string; eventId: string; companyId: string; name: string }
) {
  await tx.sponsorshipAssignment.update({
    where: { id },
    data: { cancelledAt: new Date(), revision: { increment: 1 } }
  });
  await audit(tx, {
    actor,
    eventId,
    targetId: companyId,
    targetLabel: name,
    action: 'company.package_cancelled',
    details: { assignmentId: id }
  });
}

export function changeAssignment(
  userId: string,
  eventId: string,
  operation: string,
  body: unknown
) {
  const data =
    operation === 'cancel-package'
      ? { ...input(assignment, body), progress: false as const }
      : { ...input(delivery, body), progress: true as const };
  return workspaceTransaction(async (tx) => {
    const { manager, member } = await requireCompanyEventAccess(tx, userId, eventId);
    const { progress } = data;
    if (!manager && !progress) throw new OperationError(403);
    const row = await tx.sponsorshipAssignment.findFirst({
      where: { id: data.assignmentId, eventId }
    });
    if (!row) throw new OperationError(404);
    await requireCompany(tx, member.organizationId, row.companyId, progress);
    if (row.cancelledAt || row.revision !== data.revision) return stale();
    if (!progress) {
      await cancelAgreement(tx, member.user, row);
    } else {
      const item = await tx.sponsorshipDelivery.findFirst({
        where: { id: data.deliverableId, assignmentId: row.id },
        include: { owner: { select: { removedAt: true, user: { select: { disabled: true } } } } }
      });
      if (!item) throw new OperationError(404);
      if (!manager && item.ownerId !== member.id) throw new OperationError(403);
      if (
        item.approval === 'IN_REVIEW' ||
        item.approval === 'APPROVED' ||
        !item.deadline ||
        !item.owner ||
        item.owner.removedAt ||
        item.owner.user.disabled ||
        !item.department
      )
        return stale();
      if (data.completed > item.quantity)
        throw new OperationError(400, 'Delivered quantity exceeds the agreed quantity.');
      await tx.sponsorshipDelivery.update({
        where: { id: item.id },
        data: {
          completed: data.completed,
          revision: { increment: 1 },
          status:
            BigInt(data.completed) === item.quantity
              ? 'COMPLETED'
              : data.completed
                ? 'IN_PROGRESS'
                : 'PENDING',
          history: {
            create: {
              actor: member.user.name,
              actorId: member.user.id,
              message: 'Delivered ' + data.completed + ' of ' + item.quantity
            }
          }
        }
      });
      await audit(tx, {
        actor: member.user,
        eventId,
        targetId: row.companyId,
        targetLabel: row.name,
        action: 'company.delivery_updated',
        details: {
          assignmentId: row.id,
          deliverableId: item.id,
          previous: Number(item.completed),
          completed: data.completed
        }
      });
      await tx.sponsorshipAssignment.update({
        where: { id: row.id },
        data: { revision: { increment: 1 } }
      });
    }
    return { saved: true };
  });
}
