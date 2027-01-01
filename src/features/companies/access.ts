import 'server-only';
import type { Prisma } from '@prisma/expoos-client';
import { activeMembership, type Database } from '@/features/workspace/data';
import { managesWorkspace } from '@/features/workspace/model';
import { OperationError } from '@/server/entrypoint-policy';

export async function requireCompanyEventAccess(db: Database, userId: string, eventId: string) {
  const member = await activeMembership(db, userId);
  const manager = managesWorkspace(member?.role);
  if (
    !member ||
    (!manager &&
      !member.grants.some((grant) => grant.eventId === eventId && grant.permission === 'SALES'))
  )
    throw new OperationError(404);
  const event = await db.event.findFirst({
    where: { id: eventId, organizationId: member.organizationId },
    select: { id: true, currency: true, startDate: true }
  });
  if (!event) throw new OperationError(404);
  return { member, manager, event };
}

export async function requireCompany(
  db: Database,
  organizationId: number,
  id: string,
  writable = false
) {
  const company = await db.company.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      archivedAt: true,
      revision: true,
      normalizedName: true,
      name: true,
      websiteDomain: true
    }
  });
  if (!company) throw new OperationError(404);
  if (writable && company.archivedAt)
    throw new OperationError(409, 'Restore this company before making changes.');
  return company;
}

export const companyIdentity = {
  id: true,
  name: true,
  website: true,
  industry: true,
  country: true,
  archivedAt: true,
  revision: true,
  logo: { select: { companyId: true } }
} satisfies Prisma.CompanySelect;

export const contactIdentity = {
  id: true,
  name: true,
  title: true,
  email: true,
  whatsapp: true
} satisfies Prisma.CompanyContactSelect;

/** The revision makes each logo version its own URL, so browsers can keep it. */
export function companyLogoUrl(company: { id: string; revision: number }, eventId?: string) {
  const query = new URLSearchParams(eventId ? { eventId } : undefined);
  query.set('v', String(company.revision));
  return '/api/companies/logo/' + company.id + '?' + query;
}

export function withCompanyLogo<
  T extends { id: string; revision: number; logo: { companyId: string } | null }
>({ logo, ...company }: T, eventId?: string) {
  return { ...company, logoUrl: logo ? companyLogoUrl(company, eventId) : null };
}

export function checkRevision(current: number, submitted: number | undefined, label: string) {
  if (current !== submitted)
    throw new OperationError(409, label + ' changed. Reload it before making changes.');
}
