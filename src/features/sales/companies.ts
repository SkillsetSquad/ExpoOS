import { z } from 'zod';
import { requireCompany } from '@/features/companies/access';
import { normalizedName, websiteDomain } from '@/features/companies/normalize';
import { companySearch } from '@/features/companies/directory';
import { requireParticipation } from '@/features/companies/participation';
import {
  companyFields,
  companyId as companyKey,
  contactFields,
  linkFields,
  search
} from '@/features/companies/validation';
import { audit } from '@/features/workspace/data';
import { input } from '@/features/workspace/validation';
import { invalid, requireAdmin, type Context } from './context';

const identity = { id: true, name: true, websiteDomain: true };
const create = companyFields
  .pick({ name: true, website: true, allowDuplicate: true })
  .extend({
    role: linkFields.shape.role,
    contactName: z.string().trim().max(160).nullish(),
    contactEmail: contactFields.shape.email
  })
  .strict();

export async function searchCompanies({ tx, member }: Context, query: unknown) {
  const { q } = input(search, query);
  return {
    items: await tx.company.findMany({
      where: { organizationId: member.organizationId, archivedAt: null, ...companySearch(q) },
      select: identity,
      orderBy: { name: 'asc' },
      take: 50
    })
  };
}
export async function contacts({ tx, eventId }: Context, query: unknown) {
  const { companyId } = input(companyKey, query);
  await requireParticipation(tx, companyId, eventId);
  return {
    items: await tx.companyContact.findMany({
      where: { companyId, archivedAt: null, assignments: { some: { eventId } } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' }
    })
  };
}
export async function linkCompany({ tx, member, eventId, actor }: Context, body: unknown) {
  const { companyId, role } = input(linkFields, body);
  const company = await requireCompany(tx, member.organizationId, companyId, true);
  if (
    !(await tx.companyEvent.findUnique({ where: { companyId_eventId: { companyId, eventId } } }))
  ) {
    await tx.companyEvent.create({ data: { eventId, companyId, role } });
    await audit(tx, {
      actor,
      eventId,
      targetId: companyId,
      targetLabel: company.name,
      action: 'company.event_linked'
    });
  }
  return { saved: true };
}
export async function newCompany(ctx: Context, body: unknown) {
  const { tx, member, actor } = ctx;
  const { name, website, role, contactName, contactEmail, allowDuplicate } = input(create, body);
  if (contactEmail && !contactName) invalid('Enter a contact name.');
  const organizationId = member.organizationId;
  const domain = websiteDomain(website);
  const key = normalizedName(name);
  if (allowDuplicate) requireAdmin(ctx);
  else {
    const duplicates = await tx.company.findMany({
      where: {
        organizationId,
        OR: [
          { normalizedName: key },
          ...(domain ? [{ websiteDomain: domain }] : []),
          ...(contactEmail
            ? [
                {
                  contacts: {
                    some: {
                      email: contactEmail,
                      ...(ctx.manager
                        ? {}
                        : { archivedAt: null, assignments: { some: { eventId: ctx.eventId } } })
                    }
                  }
                }
              ]
            : [])
        ]
      },
      select: { ...identity, archivedAt: true },
      take: 10
    });
    if (duplicates.length)
      return {
        duplicates: duplicates.map(({ archivedAt, ...match }) =>
          archivedAt ? { ...match, archived: true } : match
        )
      };
  }
  const company = await tx.company.create({
    data: { organizationId, name, normalizedName: key, website, websiteDomain: domain },
    select: identity
  });
  const companyId = company.id;
  await audit(tx, { actor, targetId: companyId, targetLabel: name, action: 'company.created' });
  await linkCompany(ctx, { companyId, role });
  if (contactName) {
    const contact = await tx.companyContact.create({
      data: { companyId, name: contactName, email: contactEmail }
    });
    await tx.companyEventContact.create({
      data: { companyId, eventId: ctx.eventId, contactId: contact.id }
    });
  }
  return { company };
}
