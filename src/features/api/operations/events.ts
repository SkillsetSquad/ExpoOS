import 'server-only';
import type { Prisma } from '@prisma/expoos-client';
import { isoDate } from '@/features/workspace/data';
import { readImage, saveImage } from '@/features/workspace/event-media';
import { eventStatuses, isPublic } from '@/features/workspace/event-types';
import { saveEvent } from '@/features/workspace/events';
import { organizationId } from '@/features/workspace/model';
import { currentTimezone } from '@/features/workspace/validation';
import { appOrigin } from '@/features/auth/config';
import { getPrisma } from '@/server/db/prisma';
import { ImageResult, OperationError } from '@/server/entrypoint-policy';
import { apiUrl, file, int, revision, sample, str, type Group, type Param } from '../define';

async function events(where: Prisma.EventWhereInput) {
  const rows = await getPrisma().event.findMany({
    where: { ...where, organizationId },
    include: { images: { select: { kind: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
  });
  return rows.map((row) => {
    const image = (kind: string) =>
      row.images.some((item) => item.kind === kind)
        ? apiUrl('/events/' + row.id + '/images/' + kind)
        : null;
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status,
      country: row.country,
      city: row.city,
      venue: row.venue,
      startDate: isoDate(row.startDate),
      endDate: isoDate(row.endDate),
      timezone: currentTimezone(row.timezone),
      currency: row.currency,
      expectedAttendance: row.expectedAttendance,
      revenueTarget: row.revenueTarget?.toFixed() ?? null,
      expenseBudget: row.expenseBudget?.toFixed() ?? null,
      managerId: row.managerId,
      revision: row.revision,
      logoUrl: image('logo'),
      bannerUrl: image('banner'),
      publicUrl: isPublic(row) ? appOrigin + '/api/public/events/' + row.slug : null
    };
  });
}

async function event(id: string) {
  const [row] = await events({ id });
  if (!row) throw new OperationError(404);
  return row;
}

const eventExample = {
  id: sample.event,
  name: 'Funded Expo 2027',
  slug: 'funded-expo-2027',
  status: 'PUBLISHED',
  country: 'United Arab Emirates',
  city: 'Dubai',
  venue: 'World Trade Centre',
  startDate: '2027-03-12',
  endDate: '2027-03-13',
  timezone: 'Asia/Dubai',
  currency: 'USD',
  expectedAttendance: 2000,
  revenueTarget: '250000',
  expenseBudget: '120000',
  managerId: null,
  revision: 3,
  logoUrl: 'https://expo.example.com/api/v1/events/' + sample.event + '/images/logo',
  bannerUrl: null,
  publicUrl: 'https://expo.example.com/api/public/events/funded-expo-2027'
};

const eventFields: Param[] = [
  str('slug', 'Lowercase letters, numbers and hyphens. Locked after first publication.'),
  str('status', 'One of ' + eventStatuses.join(', ') + '.'),
  str('startDate', 'YYYY-MM-DD. Send both dates, or neither. Required to publish.'),
  str('endDate', 'YYYY-MM-DD, on or after startDate.'),
  str('timezone', 'IANA name. Defaults to the organization timezone.'),
  str('currency', 'ISO 4217 code. Defaults to the organization currency.'),
  str('country', 'Up to 100 characters.'),
  str('city', 'Up to 120 characters.'),
  str('venue', 'Up to 300 characters.'),
  int('expectedAttendance', 'Whole number.'),
  str('revenueTarget', 'Decimal string with up to three decimal places.'),
  str('expenseBudget', 'Decimal string with up to three decimal places.'),
  str('managerId', 'A team member ID from List team members.')
];

const imageNote = '{kind} is logo or banner.';

export const eventGroup: Group = {
  id: 'events',
  title: 'Events',
  description: 'Event profiles, publication and images.',
  resource: 'events',
  operations: [
    {
      id: 'list-events',
      title: 'List events',
      method: 'GET',
      path: '/events',
      access: 'read',
      reach: 'any',
      summary: 'Returns every event the key can reach, newest first.',
      response: { items: [eventExample] },
      run: async ({ key }) => ({
        items: await events(key.allEvents ? {} : { id: { in: key.eventIds } })
      })
    },
    {
      id: 'get-event',
      title: 'Get an event',
      method: 'GET',
      path: '/events/{eventId}',
      access: 'read',
      summary: 'Returns one event, including its targets and current revision.',
      response: eventExample,
      run: ({ params }) => event(params.eventId)
    },
    {
      id: 'create-event',
      title: 'Create an event',
      method: 'POST',
      path: '/events',
      access: 'write',
      status: 201,
      summary: 'Creates an event with the default sales pipeline. It starts as a draft.',
      body: [str('name', 'Up to 100 characters.', true), ...eventFields],
      example: {
        body: {
          name: 'Funded Expo 2027',
          startDate: '2027-03-12',
          endDate: '2027-03-13',
          city: 'Dubai'
        }
      },
      response: eventExample,
      run: async ({ userId, body }) => {
        const saved = await saveEvent(userId, {
          startDate: null,
          endDate: null,
          ...(body as object)
        });
        return event(saved.id);
      }
    },
    {
      id: 'update-event',
      title: 'Update an event',
      method: 'PATCH',
      path: '/events/{eventId}',
      access: 'write',
      summary: 'Changes the fields you send and leaves the rest. Send null to clear a field.',
      body: [revision, str('name', 'Up to 100 characters.'), ...eventFields],
      example: { body: { revision: 3, venue: 'World Trade Centre, Hall 4' } },
      response: eventExample,
      errors: [[409, 'The event changed since that revision, or the slug is taken or locked.']],
      run: async ({ userId, params, body }) => {
        const {
          id: _,
          logoUrl: __,
          bannerUrl: ___,
          publicUrl: ____,
          ...current
        } = await event(params.eventId);
        await saveEvent(userId, { ...current, ...(body as object) }, params.eventId);
        return event(params.eventId);
      }
    },
    {
      id: 'get-event-image',
      title: 'Download an event image',
      method: 'GET',
      path: '/events/{eventId}/images/{kind}',
      access: 'read',
      summary: 'Returns the logo or banner, whether or not the event is public.',
      notes: [imageNote],
      response: 'The image as image/webp.',
      run: async ({ userId, params }) =>
        new ImageResult(await readImage(userId, params.eventId, params.kind), false)
    },
    {
      id: 'upload-event-image',
      title: 'Upload an event image',
      method: 'PUT',
      path: '/events/{eventId}/images/{kind}',
      access: 'write',
      multipart: true,
      summary: 'Adds or replaces the logo or banner.',
      notes: [imageNote],
      body: [
        file('file', 'A still PNG, JPEG or WebP, up to 5 MB and 24 megapixels.', true),
        revision
      ],
      response: { revision: 4 },
      run: ({ userId, params, body }) => saveImage(userId, params.eventId, params.kind, body)
    },
    {
      id: 'delete-event-image',
      title: 'Delete an event image',
      method: 'DELETE',
      path: '/events/{eventId}/images/{kind}',
      access: 'write',
      summary: 'Removes the logo or banner.',
      notes: [imageNote],
      query: [revision],
      example: { query: { revision: '4' } },
      response: { revision: 5 },
      run: ({ userId, params, query }) => {
        const form = new FormData();
        form.set('revision', query.revision);
        form.set('remove', '1');
        return saveImage(userId, params.eventId, params.kind, form);
      }
    }
  ]
};
