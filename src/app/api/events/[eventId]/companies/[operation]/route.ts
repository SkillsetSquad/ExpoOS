import { listPackages, editPackages } from '@/features/companies/packages';
import { listAssignments, assignPackage, changeAssignment } from '@/features/companies/assignments';
import {
  assignEventContacts,
  eventCompanies,
  eventCompany,
  listInteractions,
  logInteraction,
  saveParticipation
} from '@/features/companies/participation';
import {
  recordSponsorshipPayment,
  sponsorshipReceipts,
  sponsorshipRevenue
} from '@/features/companies/sponsorship';
import { companyId, page } from '@/features/companies/validation';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { OperationError } from '@/server/entrypoint-policy';
import { requireAppOrigin } from '@/server/request-origin';

const companyPage = companyId.extend(page.shape);

export const GET = defineRoute('signed-in', async ({ params, query }, identity) => {
  const userId = identity.userId!;
  const eventId = input(recordId, params.eventId);
  switch (params.operation) {
    case 'packages':
      return listPackages(userId, eventId);
    case 'assignments':
      return listAssignments(userId, eventId, input(companyId, query).companyId);
    case 'sponsors':
    case 'list':
    case 'search':
      return eventCompanies(userId, eventId, query, params.operation);
    case 'profile':
      return eventCompany(userId, input(companyId, query).companyId, eventId);
    case 'activity': {
      const { companyId: id, after } = input(companyPage, query);
      return listInteractions(userId, id, after, eventId);
    }
    case 'receipts':
      return sponsorshipReceipts(userId, eventId, query);
    case 'sponsorship': {
      const { companyId: id, after } = input(companyPage, query);
      return sponsorshipRevenue(userId, id, after, eventId);
    }
    default:
      throw new OperationError(404);
  }
});

export const POST = defineRoute('signed-in', async ({ params, body, request }, identity) => {
  requireAppOrigin(request);
  const userId = identity.userId!;
  const eventId = input(recordId, params.eventId);
  switch (params.operation) {
    case 'save-package':
    case 'archive-package':
    case 'reorder-packages':
      return editPackages(userId, eventId, params.operation, body);
    case 'assign-package':
      return assignPackage(userId, eventId, body);
    case 'cancel-package':
    case 'update-delivery':
      return changeAssignment(userId, eventId, params.operation, body);
    case 'link':
      return saveParticipation(userId, eventId, body);
    case 'assign-contacts':
      return assignEventContacts(userId, eventId, body);
    case 'log-interaction':
      return logInteraction(userId, body, eventId);
    case 'record-payment':
      return recordSponsorshipPayment(userId, eventId, body);
    default:
      throw new OperationError(404);
  }
});
