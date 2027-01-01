import 'server-only';
import { normalizedName, websiteDomain } from './normalize';
import type { Prisma } from '@prisma/expoos-client';
import { createHash } from 'node:crypto';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import {
  audit,
  isoDate,
  requireManager,
  workspaceTransaction,
  type Database
} from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import {
  checkRevision,
  companyIdentity,
  contactIdentity,
  requireCompany,
  withCompanyLogo
} from './access';
import {
  companyCreationContacts,
  companyFields,
  companyUpdate,
  contactFields,
  contactUpdate,
  directory,
  pageSize,
  search,
  whatsappNumber
} from './validation';

function escapePattern(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function companySearch(q: string): Prisma.CompanyWhereInput {
  if (!q) return {};
  const name = escapePattern(normalizedName(q));
  const domain = escapePattern(
    q
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '')
  );
  return {
    OR: [
      { normalizedName: { contains: name } },
      ...(domain ? [{ websiteDomain: { contains: domain } }] : [])
    ]
  };
}

export function numberedPage<T extends { id: string }>(rows: T[]) {
  const items = rows.slice(0, pageSize);
  return { items, nextCursor: rows.length > pageSize ? items.at(-1)?.id : undefined };
}

/** Continues after the row a cursor names, which must still be in the list. */
export async function afterRow(
  after: string | undefined,
  find: (id: string) => PromiseLike<unknown>
): Promise<{ cursor?: { id: string }; skip?: number }> {
  if (!after) return {};
  if (!(await find(after))) throw new OperationError(409, 'Results changed. Reload and try again.');
  return { cursor: { id: after }, skip: 1 };
}

export function companyCursor({ normalizedName, id }: { normalizedName: string; id: string }) {
  const nameVersion = createHash('sha256').update(normalizedName).digest('base64url');
  return id + '.' + nameVersion;
}

export async function companyPageWhere(
  db: Database,
  where: Prisma.CompanyWhereInput,
  after?: string
) {
  if (after === undefined) return where;
  const parsedId = recordId.safeParse(after.split('.')[0]);
  const cursor = parsedId.success
    ? await db.company.findFirst({
        where: { ...where, id: parsedId.data },
        select: { id: true, normalizedName: true }
      })
    : null;
  if (!cursor || companyCursor(cursor) !== after)
    throw new OperationError(409, 'Results changed. Reload and try again.');
  const { id, normalizedName: name } = cursor;
  return {
    AND: [
      where,
      {
        id: { not: id },
        OR: [{ normalizedName: { gt: name } }, { normalizedName: name, id: { gt: id } }]
      }
    ]
  } satisfies Prisma.CompanyWhereInput;
}

export function companyPage<T extends { id: string; normalizedName: string }>(rows: T[]) {
  const items = rows.slice(0, pageSize);
  return {
    items: items.map(({ normalizedName: _, ...row }) => row),
    nextCursor: rows.length > pageSize ? companyCursor(items[pageSize - 1]!) : undefined
  };
}

export async function listCompanies(userId: string, query: unknown) {
  const { q, after, eventId, status, industry, country, managerId } = input(directory, query);
  const db = getPrisma();
  const member = await requireManager(db, userId);
  const where: Prisma.CompanyWhereInput = {
    organizationId: member.organizationId,
    ...(status === 'active' ? { archivedAt: null } : {}),
    ...(status === 'archived' ? { archivedAt: { not: null } } : {}),
    ...companySearch(q),
    industry: industry && { equals: escapePattern(industry), mode: 'insensitive' },
    country: country && { equals: escapePattern(country), mode: 'insensitive' },
    managerId,
    ...(eventId ? { events: { some: { eventId } } } : {})
  };
  const rows = await db.company.findMany({
    where: await companyPageWhere(db, where, after),
    orderBy: [{ normalizedName: 'asc' }, { id: 'asc' }],
    take: pageSize + 1,
    select: {
      ...companyIdentity,
      normalizedName: true,
      manager: {
        select: { id: true, removedAt: true, user: { select: { name: true, disabled: true } } }
      },
      _count: { select: { events: true, contacts: { where: { archivedAt: null } } } }
    }
  });
  const result = companyPage(rows);
  return { ...result, items: result.items.map((row) => withCompanyLogo(row)) };
}

export async function companyProfile(userId: string, companyId: string) {
  const db = getPrisma();
  const member = await requireManager(db, userId);
  const company = await db.company.findFirst({
    where: { id: companyId, organizationId: member.organizationId },
    select: {
      ...companyIdentity,
      email: true,
      whatsapp: true,
      revision: true,
      updatedAt: true,
      billingName: true,
      billingTaxId: true,
      billingEmail: true,
      billingAddress: true,
      billingCountry: true,
      billingCity: true,
      billingPostalCode: true,
      manager: {
        select: { id: true, removedAt: true, user: { select: { name: true, disabled: true } } }
      },
      events: {
        orderBy: [{ event: { startDate: { sort: 'desc', nulls: 'last' } } }, { eventId: 'asc' }],
        select: {
          role: true,
          revision: true,
          event: {
            select: {
              id: true,
              name: true,
              city: true,
              startDate: true,
              endDate: true,
              status: true,
              currency: true
            }
          },
          contacts: { where: { contact: { archivedAt: null } }, select: { contactId: true } },
          _count: { select: { assignments: { where: { cancelledAt: null } }, payments: true } }
        }
      }
    }
  });
  if (!company) throw new OperationError(404);
  return {
    ...withCompanyLogo(company),
    events: company.events.map(({ event, _count, ...participation }) => ({
      ...participation,
      holdsPackage: _count.assignments > 0,
      hasPayments: _count.payments > 0,
      event: { ...event, startDate: isoDate(event.startDate), endDate: isoDate(event.endDate) }
    }))
  };
}

export async function listContacts(
  userId: string,
  companyId: string,
  after?: string,
  archived = false
) {
  const db = getPrisma();
  const member = await requireManager(db, userId);
  await requireCompany(db, member.organizationId, companyId);
  const where = { companyId, archivedAt: archived ? { not: null } : null };
  const page = await afterRow(after, (id) =>
    db.companyContact.findFirst({ where: { ...where, id }, select: { id: true } })
  );
  return numberedPage(
    await db.companyContact.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      ...page,
      take: pageSize + 1,
      select: { ...contactIdentity, revision: true, archivedAt: true }
    })
  );
}

export function saveCompany(
  userId: string,
  body: unknown,
  editing: boolean,
  logo?: Uint8Array<ArrayBuffer>
) {
  const update = editing ? input(companyUpdate, body) : undefined;
  const { allowDuplicate, whatsapp, whatsappCountry, ...fields } = input(companyFields, body);
  const phone = whatsappNumber(whatsapp, whatsappCountry);
  const contacts = editing
    ? []
    : input(companyCreationContacts, body).contacts.map(
        ({ whatsapp, whatsappCountry, ...contact }) => ({
          ...contact,
          whatsapp: whatsappNumber(whatsapp, whatsappCountry)
        })
      );
  const emails = contacts.flatMap(({ email }) => (email ? [email] : []));
  if (new Set(emails).size !== emails.length)
    throw new OperationError(400, 'Use a different email address for each contact.');
  const nameKey = normalizedName(fields.name);
  const domain = websiteDomain(fields.website);
  return workspaceTransaction(async (tx) => {
    const member = await requireManager(tx, userId);
    const organizationId = member.organizationId;
    const prior = update && (await requireCompany(tx, organizationId, update.companyId, true));
    if (prior) checkRevision(prior.revision, update?.revision, 'Company');

    if (fields.managerId) {
      const manager = await tx.membership.findFirst({
        where: { id: fields.managerId, organizationId },
        select: { removedAt: true, user: { select: { disabled: true } } }
      });
      const retained =
        prior &&
        (await tx.company.findFirst({
          where: { id: prior.id, managerId: fields.managerId },
          select: { id: true }
        }));
      if (!manager || (!retained && (manager.removedAt || manager.user.disabled)))
        throw new OperationError(400, 'Choose an active organization member.');
    }

    if (
      !allowDuplicate &&
      (!prior || prior.normalizedName !== nameKey || prior.websiteDomain !== domain)
    ) {
      const matches = await tx.company.findMany({
        where: {
          organizationId,
          id: prior ? { not: prior.id } : undefined,
          OR: [{ normalizedName: nameKey }, ...(domain ? [{ websiteDomain: domain }] : [])]
        },
        orderBy: { id: 'asc' },
        take: 10,
        select: { id: true, name: true, website: true, archivedAt: true }
      });
      if (matches.length) return { saved: false as const, duplicates: matches };
    }

    const data = { ...fields, whatsapp: phone, normalizedName: nameKey, websiteDomain: domain };
    const select = { id: true, revision: true };
    const company = prior
      ? await tx.company.update({
          where: { id: prior.id },
          data: { ...data, revision: { increment: 1 } },
          select
        })
      : await tx.company.create({
          data: {
            ...data,
            organizationId,
            ...(contacts.length ? { contacts: { create: contacts } } : {}),
            ...(logo ? { logo: { create: { data: logo } } } : {})
          },
          select
        });
    await audit(tx, {
      action: prior ? 'company.updated' : 'company.created',
      actor: member.user,
      targetId: company.id,
      targetLabel: fields.name
    });
    return { saved: true as const, company };
  });
}

export function archiveCompany(
  userId: string,
  companyId: string,
  submittedRevision: number,
  archive: boolean
) {
  return workspaceTransaction(async (tx) => {
    const member = await requireManager(tx, userId);
    const company = await requireCompany(tx, member.organizationId, companyId);
    checkRevision(company.revision, submittedRevision, 'Company');
    if (Boolean(company.archivedAt) === archive) return { revision: company.revision };
    const saved = await tx.company.update({
      where: { id: companyId },
      data: { archivedAt: archive ? new Date() : null, revision: { increment: 1 } },
      select: { revision: true }
    });
    await audit(tx, {
      action: archive ? 'company.archived' : 'company.restored',
      actor: member.user,
      targetId: companyId
    });
    return saved;
  });
}

export function saveContact(userId: string, body: unknown, editing: boolean) {
  const update = editing ? input(contactUpdate, body) : undefined;
  const { companyId, whatsapp, whatsappCountry, ...values } = input(contactFields, body);
  const fields = { ...values, whatsapp: whatsappNumber(whatsapp, whatsappCountry) };
  return workspaceTransaction(async (tx) => {
    const member = await requireManager(tx, userId);
    await requireCompany(tx, member.organizationId, companyId, true);
    const prior =
      update &&
      (await tx.companyContact.findFirst({
        where: { id: update.contactId, companyId, archivedAt: null },
        select: { id: true, revision: true }
      }));
    if (update) {
      if (!prior) throw new OperationError(404);
      checkRevision(prior.revision, update.revision, 'Contact');
    }
    if (
      fields.email &&
      (await tx.companyContact.findFirst({
        where: { companyId, email: fields.email, id: prior ? { not: prior.id } : undefined },
        select: { id: true }
      }))
    )
      throw new OperationError(409, 'This email already belongs to a contact at this company.');

    const select = { ...contactIdentity, revision: true, archivedAt: true };
    const contact = prior
      ? await tx.companyContact.update({
          where: { id: prior.id },
          data: { ...fields, revision: { increment: 1 } },
          select
        })
      : await tx.companyContact.create({ data: { ...fields, companyId }, select });
    await audit(tx, { action: 'company.contact_changed', actor: member.user, targetId: companyId });
    return contact;
  });
}

export function archiveContact(
  userId: string,
  companyId: string,
  contactId: string,
  submittedRevision: number,
  archive: boolean
) {
  return workspaceTransaction(async (tx) => {
    const member = await requireManager(tx, userId);
    await requireCompany(tx, member.organizationId, companyId, true);
    const contact = await tx.companyContact.findFirst({
      where: { companyId, id: contactId },
      select: { revision: true, archivedAt: true }
    });
    if (!contact) throw new OperationError(404);
    checkRevision(contact.revision, submittedRevision, 'Contact');
    if (Boolean(contact.archivedAt) === archive) return { revision: contact.revision };
    const saved = await tx.companyContact.update({
      where: { id: contactId },
      data: { archivedAt: archive ? new Date() : null, revision: { increment: 1 } },
      select: { revision: true }
    });
    // Assignment editors only see active contacts. Any visibility change invalidates
    // their revision so a stale form cannot overwrite a roster after an archive or restore.
    await tx.companyEvent.updateMany({
      where: { companyId, contacts: { some: { contactId } } },
      data: { revision: { increment: 1 } }
    });
    await audit(tx, { action: 'company.contact_changed', actor: member.user, targetId: companyId });
    return saved;
  });
}

export async function listRelationshipManagers(userId: string, query: unknown) {
  const { q, after } = input(search, query);
  const db = getPrisma();
  const member = await requireManager(db, userId);
  const where: Prisma.MembershipWhereInput = {
    organizationId: member.organizationId,
    removedAt: null,
    user: {
      disabled: false,
      name: q ? { contains: escapePattern(q), mode: 'insensitive' } : undefined
    }
  };
  const page = await afterRow(after, (id) =>
    db.membership.findFirst({ where: { ...where, id }, select: { id: true } })
  );
  const result = numberedPage(
    await db.membership.findMany({
      where,
      orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
      ...page,
      take: pageSize + 1,
      select: { id: true, user: { select: { name: true } } }
    })
  );
  return { ...result, items: result.items.map(({ id, user }) => ({ id, name: user.name })) };
}
