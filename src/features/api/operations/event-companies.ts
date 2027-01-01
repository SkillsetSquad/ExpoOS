import 'server-only';
import { companyLogo } from '@/features/companies/logo';
import {
  assignEventContacts,
  eventCompanies,
  eventCompany,
  listInteractions,
  logInteraction,
  requireParticipation,
  saveParticipation
} from '@/features/companies/participation';
import { page } from '@/features/companies/validation';
import { salesOperation } from '@/features/sales/service';
import { input } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { ImageResult, OperationError } from '@/server/entrypoint-policy';
import {
  after,
  apiUrl,
  bool,
  duplicateResponse,
  list,
  revision,
  sample,
  str,
  type Group
} from '../define';
import { interactionBody, interactionExample, loggedExample } from './companies';

const logoPath = (eventId: string, companyId: string) =>
  apiUrl('/events/' + eventId + '/companies/' + companyId + '/logo');

const identity = {
  id: sample.company,
  name: 'Acme Markets',
  website: 'https://acme.example/',
  industry: 'Brokerage',
  country: 'Cyprus',
  archivedAt: null,
  revision: 2,
  logoUrl: null
};

const roles = 'SPONSOR, EXHIBITOR or BOTH.';

export const eventCompanyGroup: Group = {
  id: 'event-companies',
  title: 'Event companies',
  description: 'The sponsors and exhibitors of one event, and their event contacts.',
  resource: 'companies',
  operations: [
    {
      id: 'list-event-companies',
      title: 'List event companies',
      method: 'GET',
      path: '/events/{eventId}/companies',
      access: 'read',
      summary: 'Returns up to 50 companies linked to the event, by name.',
      query: [
        str('q', 'Matches the name or website domain.'),
        str('view', 'sponsors to list only sponsors and package holders.'),
        after
      ],
      response: {
        items: [
          {
            ...identity,
            link: { role: 'SPONSOR', revision: 1, _count: { contacts: 1 } },
            lastInteractionAt: sample.time
          }
        ],
        nextCursor: null
      },
      run: async ({ userId, params: { eventId }, query: { view, ...query } }) => {
        const result = await eventCompanies(
          userId,
          eventId,
          query,
          view === 'sponsors' ? 'sponsors' : 'list'
        );
        return {
          items: result.items.map((row) => {
            const item = row as Extract<typeof row, { logoUrl: string | null }>;
            return { ...item, logoUrl: item.logoUrl ? logoPath(eventId, item.id) : null };
          }),
          nextCursor: result.nextCursor ?? null
        };
      }
    },
    {
      id: 'search-directory',
      title: 'Search companies to link',
      method: 'GET',
      path: '/events/{eventId}/company-search',
      access: 'read',
      // The directory is shared, so searching it is not about one event.
      reach: 'all-events',
      summary:
        'Searches the whole directory by name or domain and shows which companies are already linked.',
      query: [str('q', 'Matches the name or website domain.'), after],
      example: { query: { q: 'acme' } },
      response: {
        items: [
          {
            id: sample.company,
            name: 'Acme Markets',
            websiteDomain: 'acme.example',
            link: { role: 'SPONSOR', revision: 1 }
          }
        ],
        nextCursor: null
      },
      run: async ({ userId, params, query }) => {
        const result = await eventCompanies(userId, params.eventId, query, 'search');
        return { items: result.items, nextCursor: result.nextCursor ?? null };
      }
    },
    {
      id: 'get-event-company',
      title: 'Get an event company',
      method: 'GET',
      path: '/events/{eventId}/companies/{companyId}',
      access: 'read',
      summary: 'Returns the company, its role in the event and its event contacts.',
      response: {
        role: 'SPONSOR',
        revision: 1,
        company: identity,
        contacts: [
          {
            id: sample.contact,
            name: 'Sam Lee',
            title: 'Marketing lead',
            email: 'sam@acme.example',
            whatsapp: '+35799123456'
          }
        ]
      },
      run: async ({ userId, params: { eventId, companyId } }) => {
        const result = await eventCompany(userId, companyId, eventId);
        return {
          ...result,
          company: {
            ...result.company,
            logoUrl: result.company.logoUrl ? logoPath(eventId, companyId) : null
          }
        };
      }
    },
    {
      id: 'create-event-company',
      title: 'Create a company in an event',
      method: 'POST',
      path: '/events/{eventId}/companies',
      access: 'write',
      status: 201,
      summary: 'Creates a company, links it to the event and can add its first contact.',
      body: [
        str('name', 'Up to 160 characters.', true),
        str('role', roles, true),
        str('website', 'https:// is added when missing.'),
        str('contactName', 'First contact.'),
        str('contactEmail', 'Needs contactName.'),
        bool('allowDuplicate', 'Create even if a similar company exists.')
      ],
      example: {
        body: {
          name: 'Nova Labs',
          role: 'EXHIBITOR',
          contactName: 'Ana Cruz',
          contactEmail: 'ana@nova.example'
        }
      },
      response: {
        company: { id: sample.company, name: 'Nova Labs', websiteDomain: null }
      },
      notes: ['A key limited to events is not told which companies a duplicate matched.'],
      errors: [[409, 'A likely duplicate. Link the existing company instead.']],
      run: async ({ key, userId, params, body }) => {
        const result = (await salesOperation(userId, params.eventId, 'company', body, true)) as {
          duplicates?: unknown;
        };
        if (!result.duplicates) return result;
        // The matches come from the shared directory.
        if (!key.allEvents)
          throw new OperationError(
            409,
            'A similar company exists. Send allowDuplicate to create it anyway.'
          );
        return duplicateResponse(result.duplicates, 'allowDuplicate');
      }
    },
    {
      id: 'link-company',
      title: 'Link a company or change its role',
      method: 'PUT',
      path: '/events/{eventId}/companies/{companyId}',
      access: 'write',
      summary: 'Adds an existing company to the event, or changes its role.',
      notes: ['A key limited to events can only change the role of a company already linked.'],
      body: [
        str('role', roles, true),
        { ...revision, required: false, description: 'The link revision, when changing a role.' }
      ],
      example: { body: { role: 'BOTH', revision: 1 } },
      response: { companyId: sample.company, eventId: sample.event, role: 'BOTH', revision: 2 },
      run: async ({ key, userId, params, body }) => {
        // Linking by ID would pull any company in the directory into the key's event.
        if (!key.allEvents)
          await requireParticipation(getPrisma(), params.companyId, params.eventId);
        return saveParticipation(userId, params.eventId, {
          ...(body as object),
          companyId: params.companyId
        });
      }
    },
    {
      id: 'set-event-contacts',
      title: 'Set event contacts',
      method: 'PUT',
      path: '/events/{eventId}/companies/{companyId}/contacts',
      access: 'write',
      summary: 'Replaces the contacts who represent the company at this event.',
      notes: ['A key limited to events can only keep or remove contacts already representing it.'],
      body: [
        { ...revision, description: 'The link revision from Get an event company.' },
        list('contactIds', 'Active contacts of this company.', true)
      ],
      example: { body: { revision: 2, contactIds: [sample.contact] } },
      response: { revision: 3 },
      run: async ({ key, userId, params, body }) => {
        // Adding by ID would show the key a contact from the shared directory.
        if (!key.allEvents) {
          const { contactIds } = body as { contactIds: unknown[] };
          const current = await getPrisma().companyEventContact.findMany({
            where: { companyId: params.companyId, eventId: params.eventId },
            select: { contactId: true }
          });
          if (contactIds.some((id) => !current.some((row) => row.contactId === id)))
            throw new OperationError(403, 'Only a key for all events can add an event contact.');
        }
        return assignEventContacts(userId, params.eventId, {
          ...(body as object),
          companyId: params.companyId
        });
      }
    },
    {
      id: 'list-event-interactions',
      title: 'List event interactions',
      method: 'GET',
      path: '/events/{eventId}/companies/{companyId}/interactions',
      access: 'read',
      summary: 'Returns the interactions logged against this company for this event.',
      query: [after],
      response: { items: [{ ...interactionExample, eventId: sample.event }], nextCursor: null },
      run: async ({ userId, params: { eventId, companyId }, query }) => {
        const result = await listInteractions(userId, companyId, input(page, query).after, eventId);
        return { items: result.items, nextCursor: result.nextCursor ?? null };
      }
    },
    {
      id: 'log-event-interaction',
      title: 'Log an event interaction',
      method: 'POST',
      path: '/events/{eventId}/companies/{companyId}/interactions',
      access: 'write',
      status: 201,
      summary: 'Records a conversation about this event.',
      body: interactionBody,
      example: { body: { channel: 'EMAIL', summary: 'Sent the booth layout.' } },
      response: loggedExample,
      run: ({ userId, params, body }) =>
        logInteraction(userId, { ...(body as object), companyId: params.companyId }, params.eventId)
    },
    {
      id: 'get-event-company-logo',
      title: 'Download an event company logo',
      method: 'GET',
      path: '/events/{eventId}/companies/{companyId}/logo',
      access: 'read',
      summary: 'Returns the logo of a company linked to the event.',
      response: 'The image as image/webp.',
      run: async ({ userId, params }) =>
        new ImageResult(await companyLogo(userId, params.companyId, params.eventId), false)
    }
  ]
};
