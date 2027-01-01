import { Prisma } from '@prisma/expoos-client';
import { z } from 'zod';
import { requireCompany } from '@/features/companies/access';
import { cancelAgreement, confirmAgreement } from '@/features/companies/assignments';
import { money, quantity, version } from '@/features/companies/packages';
import { requireParticipation } from '@/features/companies/participation';
import { currencies, input, recordId } from '@/features/workspace/validation';
import { OperationError } from '@/server/entrypoint-policy';
import {
  conflict,
  findDeal,
  invalid,
  label,
  logChange,
  peopleWhere,
  versioned,
  type Context
} from './context';

const proposal = version.extend({ units: quantity, unitPrice: money });
const fields = z.object({
  id: recordId.optional(),
  revision: z.int().nonnegative().optional(),
  requestId: z.uuid().optional(),
  name: label,
  companyId: recordId,
  contactId: recordId.nullable().optional(),
  salespersonId: recordId.nullable(),
  currency: z.string().refine((c) => currencies.includes(c)),
  value: z.string(),
  expectedClose: z.iso.date().nullable(),
  proposal: proposal.nullable(),
  dueLocal: z.iso
    .datetime({ local: true, precision: -1 })
    .refine((v) => v.length === 16)
    .nullable()
    .optional(),
  timezone: z.string().optional()
});
const Total = Prisma.Decimal.clone({ precision: 25 });
type Row = Awaited<ReturnType<typeof findDeal>>;

async function terms(ctx: Context, data: z.infer<typeof fields>, prior?: Row) {
  const p = data.proposal;
  const old = prior?.proposal;
  const same = old && p && old.packageId === p.packageId && old.revision === p.revision;
  if (
    old?.assignmentId &&
    !old.assignment?.cancelledAt &&
    (!same || p!.units !== old.units || !old.unitPrice.equals(p!.unitPrice))
  )
    invalid('Confirmed agreement terms are locked.');
  if (!p) return null;
  if (same) {
    if (prior?.currency !== data.currency) invalid('Keep the captured package currency.');
    return { ...p, name: old.name, price: old.price };
  }
  const offer = await ctx.tx.sponsorshipPackage.findFirst({
    where: { eventId: ctx.eventId, id: p.packageId }
  });
  if (
    !offer ||
    offer.archived ||
    offer.revision !== p.revision ||
    offer.currency !== data.currency ||
    offer.currency !== ctx.currency
  )
    conflict();
  return { ...p, name: offer.name, price: offer.price };
}

// Resolve wall time in PostgreSQL using the event zone. Reject skipped DST times.
async function dueTime({ tx, eventId }: Context, local: string | null) {
  if (!local) return null;
  const [row] = await tx.$queryRaw<{ due: Date; valid: boolean }[]>`
 SELECT t AT TIME ZONE timezone AS due, ((t AT TIME ZONE timezone) AT TIME ZONE timezone) = t AS valid
 FROM "Event", (SELECT ${local}::timestamp AS t) wall WHERE id=${eventId}`;
  if (!row.valid) invalid('That time does not exist in the event timezone.');
  return row.due;
}
export async function saveDeal(ctx: Context, body: unknown) {
  const { tx, member, eventId } = ctx;
  const data = input(fields, body);
  const { companyId, salespersonId, contactId, name, currency, requestId } = data;
  const payload = JSON.stringify(data);
  const prior = data.id ? await findDeal(ctx, data) : undefined;
  if (prior && (prior.revision !== data.revision || prior.companyId !== companyId)) conflict();
  if (!prior) {
    if (!requestId) invalid('Missing request ID.');
    const previous = await tx.salesDeal.findUnique({
      where: { eventId_requestId: { eventId, requestId } }
    });
    if (previous) {
      if (!previous.requestPayload || previous.requestPayload !== payload)
        throw new OperationError(
          409,
          'This request already created a deal with different or unknown terms. Reload the pipeline to find it.'
        );
      return { saved: true, id: previous.id };
    }
  }
  await requireCompany(tx, member.organizationId, companyId, true);
  await requireParticipation(tx, companyId, eventId);
  if (
    contactId &&
    contactId !== prior?.contactId &&
    !(await tx.companyEventContact.count({
      where: { eventId, companyId, contactId, contact: { archivedAt: null } }
    }))
  )
    invalid('Choose a contact linked to this event.');
  if (
    salespersonId &&
    salespersonId !== prior?.salespersonId &&
    !(await tx.membership.count({ where: { id: salespersonId, ...peopleWhere(ctx) } }))
  )
    invalid('Choose an active event salesperson.');
  const snapshot = await terms(ctx, data, prior);
  if (prior?.stage.outcome === 'WON' && snapshot && !prior.proposal)
    invalid('Reopen the deal before adding a sponsorship package.');
  const value = snapshot
    ? new Total(snapshot.unitPrice).mul(snapshot.units).toFixed()
    : input(money, data.value);
  const expectedClose = data.expectedClose ? new Date(data.expectedClose) : null;
  if (data.dueLocal !== undefined && data.timezone) {
    const event = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { timezone: true }
    });
    if (event.timezone !== data.timezone) conflict();
  }
  const dueAt =
    data.dueLocal === undefined
      ? (prior?.followUps[0]?.dueAt ?? null)
      : await dueTime(ctx, data.dueLocal);
  if (dueAt && prior?.closedAt) invalid('Reopen this deal to schedule a follow-up.');
  const fieldsToSave = {
    name,
    contactId: contactId === undefined ? (prior?.contactId ?? null) : contactId,
    salespersonId,
    currency,
    value,
    expectedClose
  };
  const first = prior
    ? null
    : await tx.salesStage.findFirstOrThrow({
        where: { eventId, outcome: 'OPEN' },
        orderBy: { position: 'asc' }
      });
  const deal = prior
    ? await tx.salesDeal.update({
        where: { id: prior.id },
        data: { ...fieldsToSave, revision: { increment: 1 } }
      })
    : await tx.salesDeal.create({
        data: {
          ...fieldsToSave,
          companyId,
          eventId,
          stageId: first!.id,
          requestId: requestId!,
          requestPayload: payload
        }
      });
  const id = deal.id;
  if (snapshot)
    await tx.salesProposal.upsert({
      where: { dealId: id },
      create: { ...snapshot, dealId: id },
      update: {
        ...snapshot,
        ...(prior?.proposal?.assignment?.cancelledAt ? { assignmentId: null } : {})
      }
    });
  else if (prior?.proposal) await tx.salesProposal.delete({ where: { dealId: id } });
  const changes: string[] = [];
  if (first) changes.push('Created in ' + first.name);
  if (!prior || !prior.value.equals(value) || prior.currency !== currency)
    changes.push('Value ' + currency + ' ' + value);
  if (snapshot) changes.push(snapshot.name + ' × ' + snapshot.units + ' at ' + snapshot.unitPrice);
  else if (prior?.proposal) changes.push('Proposal removed');
  if ((prior?.salespersonId ?? null) !== salespersonId) {
    const person =
      salespersonId &&
      (await tx.membership.findUniqueOrThrow({
        where: { id: salespersonId },
        include: { user: true }
      }));
    changes.push(person ? 'Assigned to ' + person.user.name : 'Unassigned');
  }
  const pending = prior?.followUps[0];
  if (pending?.dueAt.getTime() !== dueAt?.getTime()) {
    if (pending)
      await tx.salesFollowUp.update({
        where: { id: pending.id },
        data: { endedAt: new Date(), result: dueAt ? 'RESCHEDULED' : 'COMPLETED' }
      });
    if (dueAt) await tx.salesFollowUp.create({ data: { dealId: id, dueAt } });
    changes.push(dueAt ? 'Follow-up scheduled for ' + data.dueLocal : 'Follow-up completed');
  }
  await logChange(ctx, deal, changes.join(' · ') || 'Deal updated');
  return { saved: true, id };
}

const move = versioned.extend({ stageId: recordId, reasonId: recordId.nullish() });
export async function moveDeal(ctx: Context, body: unknown) {
  const { tx, eventId } = ctx;
  const data = input(move, body);
  const deal = await findDeal(ctx, data);
  if (deal.revision !== data.revision) conflict();
  await requireCompany(tx, ctx.member.organizationId, deal.companyId, true);
  const target = await tx.salesStage.findFirst({ where: { id: data.stageId, eventId } });
  if (!target) conflict();
  if (deal.stageId === target.id) return { saved: true };
  const closedAt = target.outcome === 'OPEN' ? null : new Date();
  const lostReason =
    target.outcome === 'LOST' && data.reasonId
      ? (await tx.salesLostReason.findFirst({ where: { eventId, id: data.reasonId } }))?.name
      : null;
  if (target.outcome === 'LOST' && !lostReason) invalid('Choose a lost deal reason.');
  const proposal = deal.proposal;
  if (
    target.outcome === 'WON' &&
    proposal &&
    (!proposal.assignmentId || proposal.assignment?.cancelledAt)
  ) {
    if (!ctx.settles)
      throw new OperationError(
        403,
        'An owner or admin must confirm the package before Sales can mark this deal won.'
      );
    await reserveProposal(ctx, deal);
  }
  const released =
    target.outcome === 'LOST' && !proposal?.assignment?.cancelledAt ? proposal?.assignmentId : null;
  if (released) {
    // Cancelling an agreement is for owners and admins, whichever screen it starts from.
    if (!ctx.settles)
      throw new OperationError(
        403,
        'An owner or admin must mark this deal lost, because it releases a confirmed package.'
      );
    const row = await tx.sponsorshipAssignment.findUniqueOrThrow({ where: { id: released } });
    await cancelAgreement(tx, ctx.actor, row);
  }
  await tx.salesDeal.update({
    where: { id: deal.id },
    data: {
      stageId: target.id,
      closedAt,
      lostReason: lostReason ?? null,
      revision: { increment: 1 }
    }
  });
  if (closedAt)
    await tx.salesFollowUp.updateMany({
      where: { dealId: deal.id, endedAt: null },
      data: { endedAt: closedAt, result: 'CLOSED' }
    });
  await logChange(
    ctx,
    deal,
    deal.stage.name +
      ' → ' +
      target.name +
      (lostReason ? ' · ' + lostReason : '') +
      (released ? ' · Released ' + proposal!.name + ' × ' + proposal!.units : '')
  );
  return { saved: true };
}

export async function confirmDeal(ctx: Context, body: unknown) {
  if (!ctx.settles) throw new OperationError(403);
  const { tx } = ctx;
  const data = input(versioned, body);
  const deal = await findDeal(ctx, data);
  const p = deal.proposal;
  if (!p || deal.stage.outcome === 'LOST') invalid('Select a package on an active or won deal.');
  if (p.assignmentId && !p.assignment?.cancelledAt) return { saved: true };
  if (deal.revision !== data.revision) conflict();
  await reserveProposal(ctx, deal);
  await tx.salesDeal.update({ where: { id: deal.id }, data: { revision: { increment: 1 } } });
  return { saved: true };
}

async function reserveProposal(ctx: Context, deal: Row) {
  const { tx, eventId, userId } = ctx;
  const p = deal.proposal!;
  if (p.assignment?.cancelledAt) {
    // A retry against the old confirmation must reload before reserving again.
    invalid('The linked agreement was cancelled. Save the proposal before confirming again.');
  }
  const assignmentId = await confirmAgreement(tx, userId, eventId, {
    companyId: deal.companyId,
    packageId: p.packageId,
    revision: p.revision,
    units: p.units,
    unitPrice: p.unitPrice.toFixed(),
    requestId: crypto.randomUUID()
  });
  await tx.salesProposal.update({ where: { dealId: deal.id }, data: { assignmentId } });
  await logChange(ctx, deal, 'Agreement confirmed · ' + p.name);
}
