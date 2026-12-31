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
    case 'list':
      return eventCompanies(userId, eventId, query, false);
    case 'search':
      return eventCompanies(userId, eventId, query, true);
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
