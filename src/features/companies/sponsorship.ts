import 'server-only';
import { Prisma } from '@prisma/expoos-client';
import {
  audit,
  requireManager,
  workspaceSnapshot,
  workspaceTransaction
} from '@/features/workspace/data';
import { input } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import { requireCompany, requireCompanyEventAccess } from './access';
import { afterRow, numberedPage } from './directory';
import { requireParticipation } from './participation';
import { pageSize, paymentFields, receiptQuery } from './validation';

const paymentView = {
  id: true,
  eventId: true,
  currency: true,
  amount: true,
  paidOn: true,
  reference: true,
  receiptId: true
} satisfies Prisma.SponsorshipPaymentSelect;

function serializePayment(
  payment: Prisma.SponsorshipPaymentGetPayload<{ select: typeof paymentView }>
) {
  return {
    ...payment,
    amount: payment.amount.toFixed(),
    paidOn: payment.paidOn.toISOString().slice(0, 10)
  };
}

export async function sponsorshipRevenue(
  userId: string,
  companyId: string,
  after?: string,
  eventId?: string
) {
  return workspaceSnapshot(async (db) => {
    const member = await requireManager(db, userId);
    await requireCompany(db, member.organizationId, companyId);
    if (eventId) await requireParticipation(db, companyId, eventId);
    const where = { companyId, eventId };
    const page = await afterRow(after, (id) =>
      db.sponsorshipPayment.findFirst({ where: { ...where, id }, select: { id: true } })
    );
    const rows = await db.sponsorshipPayment.findMany({
      where,
      orderBy: [{ paidOn: 'desc' }, { id: 'desc' }],
      ...page,
      take: pageSize + 1,
      select: paymentView
    });
    const totals = await db.sponsorshipPayment.groupBy({
      by: ['currency'],
      where,
      orderBy: { currency: 'asc' },
      _sum: { amount: true }
    });
    const result = numberedPage(rows);
    return {
      ...result,
      items: result.items.map(serializePayment),
      totals: totals.map(({ currency, _sum }) => ({ currency, amount: _sum.amount!.toFixed() }))
    };
  });
}

export async function sponsorshipReceipts(userId: string, eventId: string, query: unknown) {
  const { companyId, currency, after } = input(receiptQuery, query);
  const db = getPrisma();
  const member = await requireManager(db, userId);
  await requireCompany(db, member.organizationId, companyId);
  await requireParticipation(db, companyId, eventId);
  const where = { companyId, eventId, currency, receiptId: null };
  const page = await afterRow(after, (id) =>
    db.sponsorshipPayment.findFirst({ where: { ...where, id }, select: { id: true } })
  );
  const rows = await db.sponsorshipPayment.findMany({
    where,
    orderBy: [{ paidOn: 'desc' }, { id: 'desc' }],
    ...page,
    take: pageSize + 1,
    select: paymentView
  });
  const result = numberedPage(rows);
  return { ...result, items: result.items.map(serializePayment) };
}

export function recordSponsorshipPayment(userId: string, eventId: string, body: unknown) {
  const fields = input(paymentFields, body);
  const { companyId, requestId, receiptId, currency, reference } = fields;
  const amount = new Prisma.Decimal(fields.amount).mul(receiptId ? -1 : 1);
  const paidOn = new Date(fields.paidOn + 'T00:00:00.000Z');
  return workspaceTransaction(async (tx) => {
    const { member, manager } = await requireCompanyEventAccess(tx, userId, eventId);
    if (!manager) throw new OperationError(403);
    const company = await requireCompany(tx, member.organizationId, companyId);
    const key = { companyId, eventId };
    const prior = await tx.sponsorshipPayment.findUnique({
      where: { companyId_eventId_requestId: { ...key, requestId } },
      select: paymentView
    });
    if (prior) {
      if (
        prior.currency !== currency ||
        !prior.amount.equals(amount) ||
        prior.paidOn.getTime() !== paidOn.getTime() ||
        prior.reference !== reference ||
        prior.receiptId !== receiptId
      )
        throw new OperationError(
          409,
          'This payment request ID already belongs to a different transaction.'
        );
      return serializePayment(prior);
    }
    if (company.archivedAt)
      throw new OperationError(409, 'Restore this company before recording a payment.');
    const link = await requireParticipation(tx, companyId, eventId);
    // Exhibitors pay for packages. Money already received stays refundable without one, such as
    // after a lost deal releases the package.
    if (
      link.role === 'EXHIBITOR' &&
      !receiptId &&
      !(await tx.sponsorshipAssignment.count({ where: { ...key, cancelledAt: null } }))
    )
      throw new OperationError(409, 'Assign this exhibitor a package before recording a payment.');
    if (receiptId) {
      const receipt = await tx.sponsorshipPayment.findFirst({
        where: { ...key, id: receiptId, receiptId: null },
        select: { currency: true, amount: true, paidOn: true }
      });
      if (!receipt || receipt.currency !== currency)
        throw new OperationError(400, 'Select a sponsorship receipt in the same currency.');
      if (paidOn < receipt.paidOn)
        throw new OperationError(400, 'Refund date must be on or after the receipt date.');
      const { _sum } = await tx.sponsorshipPayment.aggregate({
        where: { ...key, receiptId },
        _sum: { amount: true }
      });
      if (
        receipt.amount
          .plus(_sum.amount ?? 0)
          .plus(amount)
          .isNegative()
      )
        throw new OperationError(409, 'The refund exceeds the remaining receipt amount.');
    }
    const payment = await tx.sponsorshipPayment.create({
      data: { ...key, requestId, receiptId, currency, amount, paidOn, reference },
      select: paymentView
    });
    await audit(tx, {
      action: 'company.sponsorship_recorded',
      actor: member.user,
      eventId,
      targetId: companyId
    });
    return serializePayment(payment);
  });
}
