import { z } from 'zod';
import { audit, isoDate } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { conflict, invalid, label, peopleWhere, requireAdmin, type Context } from './context';
import type { Pipeline } from './api';

/** With a deal ID, only that deal is loaded. The dashboard passes none. */
export async function pipeline(ctx: Context, only?: unknown): Promise<Pipeline> {
  const { tx, eventId, manager, member, currency } = ctx;
  const { timezone, salesVersion, stages, reasons } = await tx.event.findUniqueOrThrow({
    where: { id: eventId },
    select: {
      timezone: true,
      salesVersion: true,
      stages: { orderBy: { position: 'asc' }, select: { id: true, name: true, outcome: true } },
      reasons: { orderBy: { position: 'asc' }, select: { id: true, name: true } }
    }
  });
  const members = await tx.membership.findMany({
    where: peopleWhere(ctx),
    select: { id: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } }
  });
  const rows = await tx.salesDeal.findMany({
    where: { eventId, ...(typeof only === 'string' ? { id: only } : {}) },
    orderBy: { createdAt: 'desc' },
    include: {
      companyEvent: { select: { company: { select: { name: true } } } },
      contact: {
        select: {
          name: true,
          archivedAt: true,
          assignments: { where: { eventId }, select: { eventId: true } }
        }
      },
      salesperson: { select: { user: { select: { name: true } } } },
      proposal: { include: { assignment: { select: { cancelledAt: true } } } },
      followUps: { where: { endedAt: null }, select: { dueAt: true } }
    }
  });
  return {
    manager,
    memberId: member.id,
    timezone,
    currency,
    version: salesVersion,
    stages,
    reasons,
    people: members.map((m) => ({ id: m.id, name: m.user.name })),
    deals: rows.map((d) => {
      const visible = d.contact && !d.contact.archivedAt && d.contact.assignments.length;
      const p = d.proposal;
      return {
        id: d.id,
        name: d.name,
        companyId: d.companyId,
        companyName: d.companyEvent.company.name,
        stageId: d.stageId,
        contactId: visible ? d.contactId : null,
        contactName: visible ? d.contact!.name : null,
        salespersonId: d.salespersonId,
        salespersonName: d.salesperson?.user.name ?? null,
        revision: d.revision,
        value: d.value.toFixed(),
        currency: d.currency,
        expectedClose: isoDate(d.expectedClose),
        dueAt: d.followUps[0]?.dueAt.toISOString() ?? null,
        closedAt: d.closedAt?.toISOString() ?? null,
        lostReason: d.lostReason,
        proposal: p
          ? {
              ...p,
              assignment: undefined,
              assignmentCancelled: !!p.assignment?.cancelledAt,
              price: p.price.toFixed(),
              unitPrice: p.unitPrice.toFixed()
            }
          : null
      };
    })
  };
}

const options = z
  .array(z.object({ id: recordId.optional(), name: label }))
  .min(1)
  .max(100);
const settings = z.object({
  version: z.int().nonnegative(),
  stages: options,
  reasons: options,
  transfers: z.record(recordId, recordId).default({})
});
function validateOptions(
  items: z.infer<typeof options>,
  existing: { id: string }[],
  reserved: string[] = []
) {
  const names = new Set(reserved.map((name) => name.toLowerCase()));
  const ids = new Set(existing.map((row) => row.id));
  for (const item of items) {
    if (item.id && !ids.delete(item.id)) conflict();
    if (names.has(item.name.toLowerCase())) invalid('Each name must be unique.');
    names.add(item.name.toLowerCase());
  }
  return [...ids];
}
export async function configure(ctx: Context, body: unknown) {
  requireAdmin(ctx);
  const { tx, eventId, actor } = ctx;
  const { version, stages, reasons, transfers } = input(settings, body);
  const event = await tx.event.findUniqueOrThrow({
    where: { id: eventId },
    include: { stages: true, reasons: true }
  });
  if (event.salesVersion !== version) conflict();
  const open = event.stages.filter((s) => s.outcome === 'OPEN');
  const terminal = event.stages.filter((s) => s.outcome !== 'OPEN');
  const removed = validateOptions(
    stages,
    open,
    terminal.map((s) => s.name)
  );
  const discarded = validateOptions(reasons, event.reasons);
  for (const stageId of removed) {
    const deals = await tx.salesDeal.findMany({
      where: { eventId, stageId },
      select: { id: true }
    });
    if (!deals.length) continue;
    const to = stages.find((s) => s.id && s.id === transfers[stageId]);
    if (!to?.id) invalid('Move existing deals to a retained stage first.');
    await tx.salesDeal.updateMany({
      where: { eventId, stageId },
      data: { stageId: to.id, revision: { increment: 1 } }
    });
    const text = 'Stage removed: ' + open.find((s) => s.id === stageId)?.name + ' → ' + to.name;
    await tx.salesActivity.createMany({
      data: deals.map((d) => ({ dealId: d.id, text, author: actor.name, authorId: actor.id }))
    });
  }
  await tx.salesStage.deleteMany({ where: { eventId, id: { in: removed } } });
  await tx.salesLostReason.deleteMany({ where: { eventId, id: { in: discarded } } });
  for (const [position, { id, name }] of stages.entries()) {
    if (id) await tx.salesStage.update({ where: { id }, data: { name, position } });
    else await tx.salesStage.create({ data: { eventId, name, position } });
  }
  for (const item of terminal)
    await tx.salesStage.update({
      where: { id: item.id },
      data: { position: stages.length + Number(item.outcome === 'LOST') }
    });
  for (const [position, { id, name }] of reasons.entries()) {
    if (id) await tx.salesLostReason.update({ where: { id }, data: { name, position } });
    else await tx.salesLostReason.create({ data: { eventId, name, position } });
  }
  await tx.event.update({ where: { id: eventId }, data: { salesVersion: { increment: 1 } } });
  await audit(tx, { actor, eventId, action: 'sales.pipeline', details: { version: version + 1 } });
  return { saved: true };
}
