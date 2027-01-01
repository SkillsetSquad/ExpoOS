import 'server-only';
import type { Prisma } from '@prisma/expoos-client';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import {
  audit,
  requireManager,
  workspaceTransaction,
  type Database,
  type Transaction
} from '@/features/workspace/data';
import { input } from '@/features/workspace/validation';
import {
  checkRevision,
  companyIdentity,
  contactIdentity,
  requireCompany,
  requireCompanyEventAccess,
  withCompanyLogo
} from './access';
import { afterRow, companyPage, companyPageWhere, companySearch, numberedPage } from './directory';
import {
  assignment,
  companySearchPage,
  interactionFields,
  linkFields,
  pageSize
} from './validation';

export async function requireParticipation(db: Database, companyId: string, eventId: string) {
  const link = await db.companyEvent.findUnique({
    where: { companyId_eventId: { companyId, eventId } }
  });
  if (!link) throw new OperationError(404);
  return link;
}

export async function eventCompanies(
  userId: string,
  eventId: string,
  query: unknown,
  mode: 'list' | 'search' | 'sponsors'
) {
  const { q, after } = input(companySearchPage, query);
  const db = getPrisma();
  const { member } = await requireCompanyEventAccess(db, userId, eventId);
  const picker = mode === 'search';
  const sponsors = mode === 'sponsors';
  const participation = sponsors
    ? {
        eventId,
        OR: [
          { role: { not: 'EXHIBITOR' as const } },
          { assignments: { some: { cancelledAt: null } } }
        ]
      }
    : { eventId };
  const where = {
    organizationId: member.organizationId,
    ...companySearch(q),
    ...(picker ? { archivedAt: null } : { events: { some: participation } })
  };
  const pagination = {
    where: await companyPageWhere(db, where, after),
    orderBy: [{ normalizedName: 'asc' as const }, { id: 'asc' as const }],
    take: pageSize + 1
  };
  if (picker) {
    const result = companyPage(
      await db.company.findMany({
        ...pagination,
        select: {
          id: true,
          normalizedName: true,
          name: true,
          websiteDomain: true,
          events: { where: { eventId }, select: { role: true, revision: true } }
        }
      })
    );
    return {
      ...result,
      items: result.items.map(({ events, ...company }) => ({ ...company, link: events[0] ?? null }))
    };
  }
  const result = companyPage(
    await db.company.findMany({
      ...pagination,
      select: {
        ...companyIdentity,
        normalizedName: true,
        events: {
          where: { eventId },
          select: {
            assignments: sponsors
              ? {
                  where: { cancelledAt: null },
                  orderBy: { confirmedAt: 'desc' },
                  select: { name: true, units: true }
                }
              : false,
            role: true,
            revision: true,
            _count: { select: { contacts: { where: { contact: { archivedAt: null } } } } }
          }
        }
      }
    })
  );
  // A nested `take: 1` would load every interaction and trim the list in memory.
  const latest = await db.companyInteraction.groupBy({
    by: ['companyId'],
    where: { eventId, companyId: { in: result.items.map((company) => company.id) } },
    _max: { occurredAt: true }
  });
  const lastInteraction = new Map(
    latest.map(({ companyId, _max }) => [companyId, _max.occurredAt])
  );
  return {
    ...result,
    items: result.items.map(({ events, ...company }) => ({
      ...withCompanyLogo(company, eventId),
      link: events[0],
      lastInteractionAt: lastInteraction.get(company.id) ?? null
    }))
  };
}

export async function eventCompany(userId: string, companyId: string, eventId: string) {
  const db = getPrisma();
  const { member } = await requireCompanyEventAccess(db, userId, eventId);
  const link = await db.companyEvent.findFirst({
    where: { companyId, eventId, company: { organizationId: member.organizationId } },
    select: {
      role: true,
      revision: true,
      company: { select: companyIdentity },
      contacts: {
        where: { contact: { archivedAt: null } },
        orderBy: [{ contact: { name: 'asc' } }, { contactId: 'asc' }],
        select: { contact: { select: contactIdentity } }
      }
    }
  });
  if (!link) throw new OperationError(404);
  return {
    ...link,
    company: withCompanyLogo(link.company, eventId),
    contacts: link.contacts.map(({ contact }) => contact)
  };
}

export function saveParticipation(userId: string, eventId: string, body: unknown) {
  const { companyId, revision, role } = input(linkFields, body);
  return workspaceTransaction(async (tx) => {
    const { member, manager } = await requireCompanyEventAccess(tx, userId, eventId);
    await requireCompany(tx, member.organizationId, companyId, true);
    const key = { companyId, eventId };
    const where = { companyId_eventId: key };
    const previous = await tx.companyEvent.findUnique({ where });
    if (previous?.role === role) return previous;
    if (previous) {
      checkRevision(previous.revision, revision, 'Event link');
      if (role === 'EXHIBITOR' && !manager)
        throw new OperationError(403, 'Only Owners and Admins can remove a sponsorship role.');
      if (role === 'EXHIBITOR' && (await tx.sponsorshipPayment.count({ where: key })))
        throw new OperationError(
          409,
          'Keep the sponsorship role because this link has sponsorship transactions.'
        );
    } else if (revision !== undefined) {
      throw new OperationError(409, 'Reload the company before linking it.');
    }
    const link = previous
      ? await tx.companyEvent.update({ where, data: { role, revision: { increment: 1 } } })
      : await tx.companyEvent.create({ data: { ...key, role } });
    await audit(tx, {
      action: previous ? 'company.event_updated' : 'company.event_linked',
      actor: member.user,
      eventId,
      targetId: companyId
    });
    return link;
  });
}

export function assignEventContacts(userId: string, eventId: string, body: unknown) {
  const { companyId, revision, contactIds } = input(assignment, body);
  return workspaceTransaction(async (tx) => {
    const { member, manager } = await requireCompanyEventAccess(tx, userId, eventId);
    if (!manager) throw new OperationError(403);
    await requireCompany(tx, member.organizationId, companyId, true);
    const link = await requireParticipation(tx, companyId, eventId);
    checkRevision(link.revision, revision, 'Event link');
    const eligible = await tx.companyContact.count({
      where: { companyId, id: { in: contactIds }, archivedAt: null }
    });
    if (eligible !== contactIds.length)
      throw new OperationError(400, 'Select active contacts from this company.');
    const key = { companyId, eventId };
    await tx.companyEventContact.deleteMany({ where: { ...key, contact: { archivedAt: null } } });
    if (contactIds.length)
      await tx.companyEventContact.createMany({
        data: contactIds.map((contactId) => ({ ...key, contactId }))
      });
    const saved = await tx.companyEvent.update({
      where: { companyId_eventId: key },
      data: { revision: { increment: 1 } },
      select: { revision: true }
    });
    await audit(tx, {
      action: 'company.event_updated',
      actor: member.user,
      eventId,
      targetId: companyId
    });
    return saved;
  });
}

export async function listInteractions(
  userId: string,
  companyId: string,
  after?: string,
  eventId?: string
) {
  const db = getPrisma();
  const member = eventId
    ? (await requireCompanyEventAccess(db, userId, eventId)).member
    : await requireManager(db, userId);
  await requireCompany(db, member.organizationId, companyId);
  if (eventId) await requireParticipation(db, companyId, eventId);
  const where = { companyId, eventId };
  const page = await afterRow(after, (id) =>
    db.companyInteraction.findFirst({ where: { ...where, id }, select: { id: true } })
  );
  return numberedPage(
    await db.companyInteraction.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      ...page,
      take: pageSize + 1,
      select: {
        id: true,
        eventId: true,
        contactId: true,
        channel: true,
        summary: true,
        occurredAt: true,
        createdAt: true,
        authorName: true
      }
    })
  );
}

export async function recordInteraction(
  tx: Transaction,
  actor: { id: string; name: string; email: string },
  data: Omit<Prisma.CompanyInteractionUncheckedCreateInput, 'authorId' | 'authorName'>
) {
  const interaction = await tx.companyInteraction.create({
    data: { ...data, authorId: actor.id, authorName: actor.name },
    select: { id: true, occurredAt: true, authorName: true }
  });
  await audit(tx, {
    action: 'company.interaction_logged',
    actor,
    eventId: data.eventId ?? undefined,
    targetId: data.companyId
  });
  return interaction;
}

export function logInteraction(userId: string, body: unknown, eventId?: string) {
  const { companyId, contactId, occurredAt, ...fields } = input(interactionFields, body);
  return workspaceTransaction(async (tx) => {
    const access = eventId && (await requireCompanyEventAccess(tx, userId, eventId));
    const member = access ? access.member : await requireManager(tx, userId);
    await requireCompany(tx, member.organizationId, companyId, true);
    if (eventId) await requireParticipation(tx, companyId, eventId);
    if (
      contactId &&
      !(await tx.companyContact.findFirst({
        where: {
          companyId,
          id: contactId,
          archivedAt: null,
          ...(eventId && access && !access.manager ? { assignments: { some: { eventId } } } : {})
        },
        select: { id: true }
      }))
    )
      throw new OperationError(400, 'Select an eligible company contact.');
    return recordInteraction(tx, member.user, {
      ...fields,
      companyId,
      eventId,
      contactId,
      occurredAt: occurredAt ? new Date(occurredAt) : new Date()
    });
  });
}
