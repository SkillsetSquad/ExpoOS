import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/expoos-client';
import {
  activeMembership,
  audit,
  isoDate,
  workspaceSnapshot,
  workspaceTransaction,
  type Transaction
} from '@/features/workspace/data';
import { managesWorkspace } from '@/features/workspace/model';
import { input, recordId } from '@/features/workspace/validation';
import { readAttachment } from '@/features/workspace/attachment';
import { DownloadResult, OperationError } from '@/server/entrypoint-policy';
import { eligibleOwners } from './defaults';

const missing = (): never => {
  throw new OperationError(404);
};
function invalid(message: string): never {
  throw new OperationError(400, message);
}
async function context(tx: Transaction, userId: string, eventId: string) {
  const member = await activeMembership(tx, userId);
  if (!member) return missing();
  const manager = managesWorkspace(member.role);
  const sales = member.grants.some((g) => g.eventId === eventId && g.permission === 'SALES');
  const event = await tx.event.findFirst({
    where: { id: eventId, organizationId: member.organizationId },
    select: { timezone: true }
  });
  if (!event) return missing();
  return { member, manager, sales, event };
}
const assignment = {
  select: {
    id: true,
    name: true,
    companyId: true,
    cancelledAt: true,
    companyEvent: { select: { company: { select: { name: true, archivedAt: true } } } }
  }
};
const owner = { select: { removedAt: true, user: { select: { name: true, disabled: true } } } };
export function listDeliveries(userId: string, eventId: string, companyId?: string) {
  return workspaceSnapshot(async (tx) => {
    const { member, manager, sales, event } = await context(tx, userId, eventId);
    const rows = await tx.sponsorshipDelivery.findMany({
      where: {
        assignment: { eventId, companyId },
        ownerId: manager || sales ? undefined : member.id
      },
      orderBy: [{ deadline: 'asc' }, { position: 'asc' }, { id: 'asc' }],
      include: {
        assignment: {
          select: {
            ...assignment.select,
            proposal: { select: { deal: { select: { name: true } } } }
          }
        },
        owner,
        attachments: { select: { id: true, name: true } },
        history: {
          select: { at: true, actor: true, message: true },
          orderBy: [{ at: 'desc' }, { id: 'desc' }],
          take: 50
        }
      }
    });
    if (
      !manager &&
      !sales &&
      !rows.length &&
      !(
        companyId &&
        (await tx.sponsorshipDelivery.count({
          where: { assignment: { eventId }, ownerId: member.id }
        }))
      )
    )
      return missing();
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: event.timezone }).format(new Date());
    return {
      manager,
      members: manager ? await eligibleOwners(tx) : [],
      today,
      items: rows.map(
        ({
          assignment: a,
          owner,
          attachments,
          history,
          quantity,
          completed,
          deadline,
          assignmentId,
          ...row
        }) => {
          const canEdit = manager || row.ownerId === member.id;
          const company = a.companyEvent.company;
          return {
            ...row,
            assignmentId,
            companyId: a.companyId,
            companyName: company.name,
            packageName: a.name,
            dealName: manager || sales ? (a.proposal?.deal.name ?? null) : null,
            reference: assignmentId.slice(-8).toUpperCase(),
            ownerName: owner?.user.name ?? null,
            deadline: isoDate(deadline),
            overdue:
              !!deadline &&
              isoDate(deadline)! < today &&
              row.status !== 'COMPLETED' &&
              !a.cancelledAt &&
              !company.archivedAt,
            quantity: Number(quantity),
            completed: Number(completed),
            needsSetup:
              !deadline || !row.department || !owner || !!owner.removedAt || owner.user.disabled,
            frozen: !!a.cancelledAt || !!company.archivedAt,
            canEdit,
            attachments: canEdit ? attachments : [],
            history: canEdit ? history.map((h) => ({ ...h, at: h.at.toISOString() })) : []
          };
        }
      )
    };
  });
}

export function downloadEvidence(userId: string, eventId: string, fileId: string) {
  return workspaceSnapshot(async (tx) => {
    const { member, manager } = await context(tx, userId, eventId);
    const file = await tx.deliveryAttachment.findFirst({
      where: {
        id: fileId,
        delivery: { assignment: { eventId }, ownerId: manager ? undefined : member.id }
      }
    });
    if (!file) return missing();
    return new DownloadResult(file.data, file.name, file.mime);
  });
}

const ref = z.object({ id: recordId, revision: z.int().nonnegative() });
const command = z.discriminatedUnion('action', [
  ref.extend({
    action: z.literal('assign'),
    department: z.string().trim().min(1).max(160),
    ownerId: recordId,
    deadline: z.iso.date()
  }),
  ref.extend({
    action: z.literal('progress'),
    completed: z.int().nonnegative(),
    status: z.enum(['PENDING', 'IN_PROGRESS', 'CONFIRMED', 'COMPLETED'])
  }),
  ref.extend({ action: z.literal('submit') }),
  ref.extend({ action: z.literal('approve'), note: z.string().trim().max(2000).optional() }),
  ref.extend({
    action: z.literal('reject'),
    note: z.string().trim().min(1, 'Explain what needs changing.').max(2000)
  }),
  ref.extend({ action: z.literal('upload'), requestId: z.uuid() })
]);

export async function changeDelivery(userId: string, eventId: string, body: unknown) {
  const form = body instanceof FormData ? body : null;
  const data = input(
    command,
    form
      ? {
          ...Object.fromEntries(form),
          revision: Number(input(z.string().regex(/^\d+$/), form.get('revision')))
        }
      : body
  );
  const file = data.action === 'upload' ? await readAttachment(form?.get('file') ?? null) : null;
  return workspaceTransaction(async (tx) => {
    const { manager, member } = await context(tx, userId, eventId);
    const item = await tx.sponsorshipDelivery.findFirst({
      where: { id: data.id, assignment: { eventId }, ownerId: manager ? undefined : member.id },
      include: { assignment, owner }
    });
    if (!item) return missing();
    const a = item.assignment;
    if (a.cancelledAt || a.companyEvent.company.archivedAt)
      throw new OperationError(409, 'This agreement is read-only.');
    if (!manager && ['assign', 'approve', 'reject'].includes(data.action))
      throw new OperationError(403);
    if (data.action === 'upload' && file) {
      const prior = await tx.deliveryAttachment.findUnique({
        where: { deliveryId_requestId: { deliveryId: item.id, requestId: data.requestId } }
      });
      if (prior) {
        if (prior.name !== file.name || !file.data.equals(prior.data))
          throw new OperationError(409);
        return { saved: true };
      }
    }
    if (item.revision !== data.revision)
      throw new OperationError(409, 'This deliverable changed. Reload before saving.');
    if (
      data.action !== 'assign' &&
      (!item.owner ||
        item.owner.removedAt ||
        item.owner.user.disabled ||
        !item.deadline ||
        !item.department)
    )
      invalid('Ask an administrator to complete delivery setup.');
    const patch: Prisma.SponsorshipDeliveryUncheckedUpdateInput = { revision: { increment: 1 } };
    let message: string;
    if (data.action === 'assign') {
      const [person] = await eligibleOwners(tx, [data.ownerId]);
      if (!person) invalid('Choose an active owner.');
      patch.department = data.department;
      patch.deadline = new Date(data.deadline);
      patch.ownerId = data.ownerId;
      message = data.department + ' · ' + person.name + ' · due ' + data.deadline;
    } else if (data.action === 'approve' || data.action === 'reject') {
      if (item.approval !== 'IN_REVIEW') invalid('This item is not awaiting review.');
      patch.approval = data.action === 'approve' ? 'APPROVED' : 'CHANGES_REQUESTED';
      if (data.action === 'reject') patch.status = 'IN_PROGRESS';
      message =
        (data.action === 'approve' ? 'Approved' : 'Changes requested') +
        (data.note ? ' · ' + data.note : '');
    } else {
      if (item.approval === 'IN_REVIEW' || item.approval === 'APPROVED')
        throw new OperationError(409, 'Reviewed work is locked.');
      if (data.action === 'submit') {
        if (item.status !== 'COMPLETED' || item.completed !== item.quantity)
          invalid('Complete the work before submitting.');
        patch.approval = 'IN_REVIEW';
        message = 'Submitted for review';
      } else if (data.action === 'progress') {
        if (
          data.completed > item.quantity ||
          (data.status === 'COMPLETED') !== (BigInt(data.completed) === item.quantity) ||
          (data.status === 'PENDING' && data.completed !== 0)
        )
          invalid('Match the work status to the delivered quantity.');
        patch.status = data.status;
        patch.completed = data.completed;
        message = data.status.replace('_', ' ') + ' · ' + data.completed + ' of ' + item.quantity;
      } else {
        if (!file) invalid('Choose a file.');
        if ((await tx.deliveryAttachment.count({ where: { deliveryId: item.id } })) >= 20)
          invalid('A deliverable can hold up to 20 files.');
        patch.attachments = { create: { ...file, requestId: data.requestId } };
        message = 'Attached ' + file.name;
      }
    }
    patch.history = { create: { actorId: member.user.id, actor: member.user.name, message } };
    await tx.sponsorshipDelivery.update({ where: { id: item.id }, data: patch });
    await tx.sponsorshipAssignment.update({
      where: { id: a.id },
      data: { revision: { increment: 1 } }
    });
    await audit(tx, {
      actor: member.user,
      eventId,
      targetId: a.companyId,
      targetLabel: a.name,
      action: 'company.delivery_updated',
      details: { assignmentId: a.id, deliverableId: item.id, operation: data.action }
    });
    return { saved: true };
  });
}
