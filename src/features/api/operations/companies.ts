import 'server-only';
import {
  archiveCompany,
  archiveContact,
  companyProfile,
  listCompanies,
  listContacts,
  saveCompany,
  saveContact
} from '@/features/companies/directory';
import { companyLogo, saveCompanyLogo } from '@/features/companies/logo';
import { listInteractions, logInteraction } from '@/features/companies/participation';
import { input } from '@/features/workspace/validation';
import { organizationId } from '@/features/workspace/model';
import { getPrisma } from '@/server/db/prisma';
import { ImageResult, OperationError } from '@/server/entrypoint-policy';
import { page } from '@/features/companies/validation';
import { z } from 'zod';
import {
  after,
  apiUrl,
  bool,
  duplicateResponse,
  file,
  revision,
  sample,
  str,
  type Group,
  type Param
} from '../define';

async function company(userId: string, companyId: string) {
  const { logoUrl, manager, events, ...fields } = await companyProfile(userId, companyId);
  return {
    ...fields,
    logoUrl: logoUrl ? apiUrl('/companies/' + companyId + '/logo') : null,
    manager: manager ? { id: manager.id, name: manager.user.name } : null,
    events: events.map(({ event, contacts, ...participation }) => ({
      ...participation,
      contactIds: contacts.map((contact) => contact.contactId),
      event
    }))
  };
}

const companyExample = {
  id: sample.company,
  name: 'Acme Markets',
  website: 'https://acme.example/',
  industry: 'Brokerage',
  country: 'Cyprus',
  archivedAt: null,
  revision: 2,
  email: 'hello@acme.example',
  whatsapp: '+35799123456',
  updatedAt: sample.time,
  billingName: 'Acme Markets Ltd',
  billingTaxId: null,
  billingEmail: 'accounts@acme.example',
  billingAddress: null,
  billingCountry: 'Cyprus',
  billingCity: 'Limassol',
  billingPostalCode: null,
  logoUrl: null,
  manager: { id: sample.member, name: 'Priya Shah' },
  events: [
    {
      role: 'SPONSOR',
      revision: 1,
      holdsPackage: true,
      hasPayments: false,
      contactIds: [sample.contact],
      event: {
        id: sample.event,
        name: 'Funded Expo 2027',
        city: 'Dubai',
        startDate: '2027-03-12',
        endDate: '2027-03-13',
        status: 'PUBLISHED',
        currency: 'USD'
      }
    }
  ]
};

const companyFields: Param[] = [
  str('website', 'https:// is added when missing.'),
  str('industry', 'Up to 100 characters.'),
  str('country', 'Up to 100 characters.'),
  str('email', 'General email address.'),
  str('whatsapp', 'In international form, starting with +.'),
  str('whatsappCountry', 'Two-letter country, to read a number without +.'),
  str('billingName', 'Legal name for invoices.'),
  str('billingTaxId', 'Tax or VAT number.'),
  str('billingEmail', 'Where invoices go.'),
  str('billingAddress', 'Up to 1000 characters.'),
  str('billingCountry', 'Up to 100 characters.'),
  str('billingCity', 'Up to 120 characters.'),
  str('billingPostalCode', 'Up to 32 characters.'),
  str('managerId', 'Team member who owns the relationship.'),
  bool('allowDuplicate', 'Save even if a company has the same name or website domain.')
];

const storedFields = {
  name: true,
  website: true,
  industry: true,
  country: true,
  email: true,
  whatsapp: true,
  billingName: true,
  billingTaxId: true,
  billingEmail: true,
  billingAddress: true,
  billingCountry: true,
  billingCity: true,
  billingPostalCode: true,
  managerId: true
} as const;

const contactExample = {
  id: sample.contact,
  name: 'Sam Lee',
  title: 'Marketing lead',
  email: 'sam@acme.example',
  whatsapp: '+35799123456',
  revision: 0,
  archivedAt: null
};

const contactFields: Param[] = [
  str('title', 'Job title.'),
  str('email', 'Unique within the company.'),
  str('whatsapp', 'In international form, starting with +.'),
  str('whatsappCountry', 'Two-letter country, to read a number without +.')
];

export const interactionExample = {
  id: sample.interaction,
  eventId: null,
  contactId: sample.contact,
  channel: 'CALL',
  summary: 'Asked for the sponsorship deck.',
  occurredAt: sample.time,
  createdAt: sample.time,
  authorName: 'API key · CRM sync'
};

export const interactionBody: Param[] = [
  str('channel', 'NOTE, EMAIL, WHATSAPP, CALL, MEETING or OTHER.', true),
  str('summary', 'Up to 4000 characters.', true),
  str('contactId', 'The contact it was with.'),
  str('occurredAt', 'ISO 8601 with offset. Defaults to now.')
];

export const loggedExample = {
  id: sample.interaction,
  occurredAt: sample.time,
  authorName: 'API key · CRM sync'
};

async function setArchived(
  userId: string,
  params: Record<string, string>,
  body: unknown,
  archived: boolean
) {
  const { revision } = body as { revision: number };
  return params.contactId
    ? archiveContact(userId, params.companyId, params.contactId, revision, archived)
    : archiveCompany(userId, params.companyId, revision, archived);
}

const archiving = (
  id: string,
  title: string,
  path: string,
  archived: boolean,
  summary: string
): Group['operations'][number] => ({
  id,
  title,
  method: 'POST',
  path,
  access: 'write',
  summary,
  body: [revision],
  example: { body: { revision: 2 } },
  response: { revision: 3 },
  run: ({ userId, params, body }) => setArchived(userId, params, body, archived)
});

export const companyGroup: Group = {
  id: 'companies',
  title: 'Companies',
  description: 'The company directory shared across events, with logos and interaction history.',
  resource: 'companies',
  operations: [
    {
      id: 'list-companies',
      title: 'List companies',
      method: 'GET',
      path: '/companies',
      access: 'read',
      summary: 'Returns up to 50 companies, by name.',
      query: [
        str('q', 'Matches the name or website domain.'),
        str('status', 'active (default), archived or all.'),
        str('industry', 'Exact industry, ignoring case.'),
        str('country', 'Exact country, ignoring case.'),
        str('eventId', 'Only companies linked to this event.'),
        str('managerId', 'Only this relationship manager.'),
        after
      ],
      example: { query: { q: 'acme' } },
      response: {
        items: [
          {
            id: sample.company,
            name: 'Acme Markets',
            website: 'https://acme.example/',
            industry: 'Brokerage',
            country: 'Cyprus',
            archivedAt: null,
            revision: 2,
            manager: null,
            _count: { events: 1, contacts: 2 },
            logoUrl: null
          }
        ],
        nextCursor: null
      },
      run: async ({ userId, query }) => {
        const result = await listCompanies(userId, query);
        return {
          items: result.items.map(({ logoUrl, manager, ...row }) => ({
            ...row,
            manager: manager ? { id: manager.id, name: manager.user.name } : null,
            logoUrl: logoUrl ? apiUrl('/companies/' + row.id + '/logo') : null
          })),
          nextCursor: result.nextCursor ?? null
        };
      }
    },
    {
      id: 'get-company',
      title: 'Get a company',
      method: 'GET',
      path: '/companies/{companyId}',
      access: 'read',
      summary: 'Returns the profile, billing details and the events the company is part of.',
      response: companyExample,
      run: ({ userId, params }) => company(userId, params.companyId)
    },
    {
      id: 'create-company',
      title: 'Create a company',
      method: 'POST',
      path: '/companies',
      access: 'write',
      status: 201,
      summary: 'Adds a company to the directory, optionally with contacts.',
      body: [
        str('name', 'Up to 160 characters.', true),
        ...companyFields,
        {
          name: 'contacts',
          type: 'array',
          description: 'Up to 100 objects of name, title, email and whatsapp.'
        }
      ],
      example: {
        body: {
          name: 'Acme Markets',
          website: 'acme.example',
          contacts: [{ name: 'Sam Lee', email: 'sam@acme.example' }]
        }
      },
      response: companyExample,
      errors: [[409, 'A likely duplicate. The body lists the matches in duplicates.']],
      run: async ({ userId, body }) => {
        const result = await saveCompany(userId, body, false);
        return result.saved
          ? company(userId, result.company.id)
          : duplicateResponse(result.duplicates, 'allowDuplicate');
      }
    },
    {
      id: 'update-company',
      title: 'Update a company',
      method: 'PATCH',
      path: '/companies/{companyId}',
      access: 'write',
      summary: 'Changes the fields you send and leaves the rest. Send null to clear a field.',
      body: [revision, str('name', 'Up to 160 characters.'), ...companyFields],
      example: { body: { revision: 2, industry: 'Prop trading' } },
      response: companyExample,
      errors: [[409, 'Stale revision, archived company, or a likely duplicate.']],
      run: async ({ userId, params: { companyId }, body }) => {
        const current = await getPrisma().company.findFirst({
          where: { id: companyId, organizationId },
          select: storedFields
        });
        if (!current) throw new OperationError(404);
        const result = await saveCompany(
          userId,
          { ...current, ...(body as object), companyId },
          true
        );
        return result.saved
          ? company(userId, companyId)
          : duplicateResponse(result.duplicates, 'allowDuplicate');
      }
    },
    archiving(
      'archive-company',
      'Archive a company',
      '/companies/{companyId}/archive',
      true,
      'Hides the company from active lists and makes it read-only.'
    ),
    archiving(
      'restore-company',
      'Restore a company',
      '/companies/{companyId}/restore',
      false,
      'Brings an archived company back.'
    ),
    {
      id: 'get-company-logo',
      title: 'Download a company logo',
      method: 'GET',
      path: '/companies/{companyId}/logo',
      access: 'read',
      summary: 'Returns the logo.',
      response: 'The image as image/webp.',
      run: async ({ userId, params }) =>
        new ImageResult(await companyLogo(userId, params.companyId), false)
    },
    {
      id: 'upload-company-logo',
      title: 'Upload a company logo',
      method: 'PUT',
      path: '/companies/{companyId}/logo',
      access: 'write',
      multipart: true,
      summary: 'Adds or replaces the logo.',
      body: [file('file', 'A still PNG, JPEG or WebP, up to 5 MB.', true), revision],
      response: { revision: 3, logoUrl: 'https://expo.example.com/api/v1/companies/…/logo' },
      run: async ({ userId, params: { companyId }, body }) => {
        const saved = await saveCompanyLogo(userId, companyId, body);
        return { ...saved, logoUrl: apiUrl('/companies/' + companyId + '/logo') };
      }
    },
    {
      id: 'delete-company-logo',
      title: 'Delete a company logo',
      method: 'DELETE',
      path: '/companies/{companyId}/logo',
      access: 'write',
      summary: 'Removes the logo.',
      query: [revision],
      example: { query: { revision: '3' } },
      response: { revision: 4, logoUrl: null },
      run: ({ userId, params, query }) => {
        const form = new FormData();
        form.set('revision', query.revision);
        form.set('remove', '1');
        return saveCompanyLogo(userId, params.companyId, form);
      }
    },
    {
      id: 'list-contacts',
      title: 'List contacts',
      method: 'GET',
      path: '/companies/{companyId}/contacts',
      access: 'read',
      summary: 'Returns up to 50 contacts of a company, by name.',
      query: [str('status', 'active (default) or archived.'), after],
      response: { items: [contactExample], nextCursor: null },
      run: async ({ userId, params, query }) => {
        const filters = input(
          page.extend({ status: z.enum(['active', 'archived']).optional() }),
          query
        );
        const result = await listContacts(
          userId,
          params.companyId,
          filters.after,
          filters.status === 'archived'
        );
        return { items: result.items, nextCursor: result.nextCursor ?? null };
      }
    },
    {
      id: 'create-contact',
      title: 'Create a contact',
      method: 'POST',
      path: '/companies/{companyId}/contacts',
      access: 'write',
      status: 201,
      summary: 'Adds a person to a company.',
      body: [str('name', 'Up to 160 characters.', true), ...contactFields],
      example: { body: { name: 'Sam Lee', email: 'sam@acme.example' } },
      response: contactExample,
      run: ({ userId, params, body }) =>
        saveContact(userId, { ...(body as object), companyId: params.companyId }, false)
    },
    {
      id: 'update-contact',
      title: 'Update a contact',
      method: 'PATCH',
      path: '/companies/{companyId}/contacts/{contactId}',
      access: 'write',
      summary: 'Changes the fields you send and leaves the rest.',
      body: [revision, str('name', 'Up to 160 characters.'), ...contactFields],
      example: { body: { revision: 0, title: 'Head of marketing' } },
      response: contactExample,
      run: async ({ userId, params: { companyId, contactId }, body }) => {
        const current = await getPrisma().companyContact.findFirst({
          where: { id: contactId, companyId, company: { organizationId } },
          select: { name: true, title: true, email: true, whatsapp: true }
        });
        if (!current) throw new OperationError(404);
        return saveContact(userId, { ...current, ...(body as object), companyId, contactId }, true);
      }
    },
    archiving(
      'archive-contact',
      'Archive a contact',
      '/companies/{companyId}/contacts/{contactId}/archive',
      true,
      'Removes the contact from pickers and event assignments, keeping history.'
    ),
    archiving(
      'restore-contact',
      'Restore a contact',
      '/companies/{companyId}/contacts/{contactId}/restore',
      false,
      'Brings an archived contact back.'
    ),
    {
      id: 'list-company-interactions',
      title: 'List interactions',
      method: 'GET',
      path: '/companies/{companyId}/interactions',
      access: 'read',
      summary: 'Returns the notes, calls, emails and meetings logged for a company.',
      query: [after],
      response: { items: [interactionExample], nextCursor: null },
      run: async ({ userId, params, query }) => {
        const result = await listInteractions(userId, params.companyId, input(page, query).after);
        return { items: result.items, nextCursor: result.nextCursor ?? null };
      }
    },
    {
      id: 'log-company-interaction',
      title: 'Log an interaction',
      method: 'POST',
      path: '/companies/{companyId}/interactions',
      access: 'write',
      status: 201,
      summary: 'Records a conversation that is not tied to one event.',
      body: interactionBody,
      example: { body: { channel: 'CALL', summary: 'Asked for the sponsorship deck.' } },
      response: loggedExample,
      run: ({ userId, params, body }) =>
        logInteraction(userId, { ...(body as object), companyId: params.companyId })
    }
  ]
};
