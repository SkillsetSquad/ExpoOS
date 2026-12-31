import { z } from 'zod';
import {
  archiveCompany,
  archiveContact,
  companyProfile,
  listCompanies,
  listContacts,
  listRelationshipManagers,
  saveCompany,
  saveContact
} from '@/features/companies/directory';
import { listInteractions, logInteraction } from '@/features/companies/participation';
import { sponsorshipRevenue } from '@/features/companies/sponsorship';
import { companyId, page, revision } from '@/features/companies/validation';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { OperationError } from '@/server/entrypoint-policy';
import { requireAppOrigin } from '@/server/request-origin';

const companyPage = companyId.extend(page.shape);
const contactsPage = companyPage.extend({ status: z.enum(['active', 'archived']).optional() });
const archiveFields = companyId.extend({ revision, archived: z.boolean() });

export const GET = defineRoute('signed-in', async ({ params, query }, identity) => {
  const userId = identity.userId!;
  switch (params.operation) {
    case 'list':
      return listCompanies(userId, query);
    case 'managers':
      return listRelationshipManagers(userId, query);
    case 'profile':
      return companyProfile(userId, input(companyId, query).companyId);
    case 'contacts': {
      const { companyId: id, after, status } = input(contactsPage, query);
      return listContacts(userId, id, after, status === 'archived');
    }
    case 'activity': {
      const { companyId: id, after } = input(companyPage, query);
      return listInteractions(userId, id, after);
    }
    case 'sponsorship': {
      const { companyId: id, after } = input(companyPage, query);
      return sponsorshipRevenue(userId, id, after);
    }
    default:
      throw new OperationError(404);
  }
});

export const POST = defineRoute('signed-in', async ({ params, body, request }, identity) => {
  requireAppOrigin(request);
  const userId = identity.userId!;
  switch (params.operation) {
    case 'create':
      return saveCompany(userId, body, false);
    case 'update':
      return saveCompany(userId, body, true);
    case 'archive': {
      const { companyId: id, revision, archived } = input(archiveFields, body);
      return archiveCompany(userId, id, revision, archived);
    }
    case 'create-contact':
      return saveContact(userId, body, false);
    case 'update-contact':
      return saveContact(userId, body, true);
    case 'archive-contact': {
      const {
        companyId: id,
        contactId,
        revision,
        archived
      } = input(archiveFields.extend({ contactId: recordId }), body);
      return archiveContact(userId, id, contactId, revision, archived);
    }
    case 'log-interaction':
      return logInteraction(userId, body);
    default:
      throw new OperationError(404);
  }
});
