import 'server-only';
import { audit, requireManager, workspaceTransaction } from '@/features/workspace/data';
import { getPrisma } from '@/server/db/prisma';
import { convertEventImage } from '@/features/workspace/event-media';
import { maxImageBytes } from '@/features/workspace/event-types';
import { OperationError } from '@/server/entrypoint-policy';
import { checkRevision, companyLogoUrl, requireCompany, requireCompanyEventAccess } from './access';
import { saveCompany } from './directory';
import { requireParticipation } from './participation';

const companyDetailsLimit = 64 * 1024;
export const createCompanyUploadLimit = maxImageBytes + companyDetailsLimit + 16 * 1024;

export async function createCompanyWithLogo(userId: string, form: unknown) {
  if (!(form instanceof FormData)) throw new OperationError(400);
  await requireManager(getPrisma(), userId);
  const details = form.get('details');
  if (typeof details !== 'string' || Buffer.byteLength(details) > companyDetailsLimit)
    throw new OperationError(400, 'Invalid company details.');
  let body: unknown;
  try {
    body = JSON.parse(details);
  } catch {
    throw new OperationError(400, 'Invalid company details.');
  }
  const logo = await convertEventImage(form.get('logo'), 'logo');
  return saveCompany(userId, body, false, logo);
}

export async function companyLogo(userId: string, companyId: string, eventId?: string) {
  const db = getPrisma();
  const member = eventId
    ? (await requireCompanyEventAccess(db, userId, eventId)).member
    : await requireManager(db, userId);
  await requireCompany(db, member.organizationId, companyId);
  if (eventId) await requireParticipation(db, companyId, eventId);
  const logo = await db.companyLogo.findUnique({ where: { companyId }, select: { data: true } });
  if (!logo) throw new OperationError(404);
  return logo.data;
}

export async function saveCompanyLogo(userId: string, companyId: string, form: unknown) {
  if (!(form instanceof FormData)) throw new OperationError(400);
  const rawRevision = form.get('revision');
  if (typeof rawRevision !== 'string' || !/^\d{1,10}$/.test(rawRevision))
    throw new OperationError(400, 'Include the company revision.');
  const db = getPrisma();
  const manager = await requireManager(db, userId);
  const prior = await requireCompany(db, manager.organizationId, companyId, true);
  const revision = Number(rawRevision);
  checkRevision(prior.revision, revision, 'Company');
  const data =
    form.get('remove') === '1' ? null : await convertEventImage(form.get('file'), 'logo');

  return workspaceTransaction(async (tx) => {
    const member = await requireManager(tx, userId);
    const company = await requireCompany(tx, member.organizationId, companyId, true);
    checkRevision(company.revision, revision, 'Company');
    if (data) {
      await tx.companyLogo.upsert({
        where: { companyId },
        create: { companyId, data },
        update: { data }
      });
    } else {
      await tx.companyLogo.deleteMany({ where: { companyId } });
    }
    const saved = await tx.company.update({
      where: { id: companyId },
      data: { revision: { increment: 1 } },
      select: { revision: true }
    });
    await audit(tx, { action: 'company.updated', actor: member.user, targetId: companyId });
    return {
      ...saved,
      logoUrl: data ? companyLogoUrl({ id: companyId, revision: saved.revision }) : null
    };
  });
}
