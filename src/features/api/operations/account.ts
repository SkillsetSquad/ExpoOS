import 'server-only';
import { z } from 'zod';
import { auditPage } from '@/features/workspace/data';
import { auditLabels, organizationId } from '@/features/workspace/model';
import { updateOrganization } from '@/features/workspace/settings';
import { currentTimezone, input, recordId } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import { after, sample, str, type Group } from '../define';

async function organization() {
  const { name, currency, timezone } = await getPrisma().organization.findUniqueOrThrow({
    where: { id: organizationId }
  });
  return { name, currency, timezone: currentTimezone(timezone) };
}

const organizationExample = { name: 'Funded Expo', currency: 'USD', timezone: 'Asia/Dubai' };

export const keyGroup: Group = {
  id: 'api-key',
  title: 'API key',
  description: 'Check a key before you build on it.',
  operations: [
    {
      id: 'get-key',
      title: 'Get the current key',
      method: 'GET',
      path: '/me',
      access: 'read',
      reach: 'any',
      summary: 'Returns the name, permissions and events of the key making the request.',
      response: {
        name: 'Website registrations',
        allEvents: false,
        eventIds: [sample.event],
        scopes: ['events:read', 'attendees:write']
      },
      run: async ({ key: { name, allEvents, eventIds, scopes } }) => ({
        name,
        allEvents,
        eventIds,
        scopes
      })
    }
  ]
};

export const organizationGroup: Group = {
  id: 'organization',
  title: 'Organization',
  description: 'The organization this installation belongs to, and the defaults for new events.',
  resource: 'organization',
  operations: [
    {
      id: 'get-organization',
      title: 'Get the organization',
      method: 'GET',
      path: '/organization',
      access: 'read',
      reach: 'any',
      summary: 'Returns the organization name and its default currency and timezone.',
      response: organizationExample,
      run: organization
    },
    {
      id: 'update-organization',
      title: 'Update the organization',
      method: 'PATCH',
      path: '/organization',
      access: 'write',
      summary: 'Changes the name or the defaults for new events. Send only what changes.',
      body: [
        str('name', 'Up to 100 characters.'),
        str('currency', 'ISO 4217 code, such as USD.'),
        str('timezone', 'IANA name, such as Asia/Dubai.')
      ],
      example: { body: { timezone: 'Asia/Dubai' } },
      response: organizationExample,
      run: async ({ userId, body }) => {
        const original = await organization();
        await updateOrganization(userId, { ...original, ...(body as object), original });
        return organization();
      }
    }
  ]
};

export const activityGroup: Group = {
  id: 'activity',
  title: 'Activity log',
  description: 'The audit trail of changes made in the dashboard and through the API.',
  resource: 'activity',
  operations: [
    {
      id: 'list-activity',
      title: 'List activity',
      method: 'GET',
      path: '/activity',
      access: 'read',
      summary: 'Returns up to 50 entries, newest first.',
      query: [
        str('action', 'Only this action, such as event.updated.'),
        str('eventId', 'Only entries that concern this event.'),
        after
      ],
      example: { query: { action: 'event.updated' } },
      response: {
        items: [
          {
            id: 'cm5act0000000000000000001',
            action: 'event.updated',
            actorId: 'apikey:cm5key0000000000000000001',
            actorName: 'API key · Website',
            targetId: sample.event,
            targetLabel: 'Funded Expo 2027',
            eventId: sample.event,
            details: {},
            createdAt: sample.time
          }
        ],
        nextCursor: null
      },
      run: async ({ query }) => {
        const filters = input(
          z.object({
            action: z.string().optional(),
            eventId: recordId.optional(),
            after: recordId.optional()
          }),
          query
        );
        if (filters.action && !Object.hasOwn(auditLabels, filters.action))
          throw new OperationError(400, 'Unknown action.');
        const page = await auditPage(getPrisma(), filters);
        return {
          items: page.rows.map(
            ({ organizationId: _, affectedEventIds: __, createdAt, ...row }) => ({
              ...row,
              createdAt: createdAt.toISOString()
            })
          ),
          nextCursor: page.nextCursor ?? null
        };
      }
    }
  ]
};
