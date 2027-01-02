import 'server-only';
import { capacityList } from '@/features/tickets/capacity-operations';
import type { TicketForm, TicketRow } from '@/features/tickets/api';
import {
  ticketDashboard,
  ticketEvent,
  ticketList,
  updateTickets
} from '@/features/tickets/dashboard';
import { OperationError } from '@/server/entrypoint-policy';
import type { ApiKeyPrincipal } from '../keys';
import { grants, type Access } from '../scopes';
import {
  bool,
  int,
  list,
  revision,
  sample,
  str,
  type Group,
  type Operation,
  type Param
} from '../define';

type Body = Record<string, unknown>;

/** The same defaults as the dashboard's new ticket form. The currency is the event's. */
const newTicket: Omit<TicketForm, 'name' | 'inventory' | 'currency'> = {
  categoryId: null,
  allocationId: null,
  description: '',
  colour: '#0b686e',
  pricing: 'FREE',
  price: '0',
  taxMode: 'NONE',
  taxLabel: '',
  // Left empty so that a taxed type is refused until the caller states the rate.
  taxRate: '',
  minPurchase: 1,
  maxPurchase: 10,
  maxPerAttendee: 1,
  salesStart: '',
  salesEnd: '',
  validFrom: '',
  validThrough: '',
  benefits: '',
  terms: '',
  cancellationPolicy: '',
  approvalRequired: false,
  transferEligible: false,
  waitlistEligible: false,
  visibility: 'PUBLIC',
  control: 'DRAFT'
};

// Listed field by field, so a new column is not published by accident.
const formFields = (row: TicketForm): TicketForm => ({
  categoryId: row.categoryId,
  allocationId: row.allocationId,
  name: row.name,
  description: row.description,
  colour: row.colour,
  pricing: row.pricing,
  price: row.price,
  currency: row.currency,
  taxMode: row.taxMode,
  taxLabel: row.taxLabel,
  taxRate: row.taxRate,
  inventory: row.inventory,
  minPurchase: row.minPurchase,
  maxPurchase: row.maxPurchase,
  maxPerAttendee: row.maxPerAttendee,
  salesStart: row.salesStart,
  salesEnd: row.salesEnd,
  validFrom: row.validFrom,
  validThrough: row.validThrough,
  benefits: row.benefits,
  terms: row.terms,
  cancellationPolicy: row.cancellationPolicy,
  approvalRequired: row.approvalRequired,
  transferEligible: row.transferEligible,
  waitlistEligible: row.waitlistEligible,
  visibility: row.visibility,
  control: row.control
});

const ticketType = (row: TicketRow, key: ApiKeyPrincipal) => ({
  id: row.id,
  revision: row.revision,
  ...formFields(row),
  control: row.archived ? 'ARCHIVED' : row.control,
  status: row.status,
  reason: row.reason,
  issued: row.issued,
  held: row.held,
  salesStartAt: row.salesStartAt,
  salesEndAt: row.salesEndAt,
  credentials: row.credentials.map((item) => ({
    id: item.id,
    expiresAt: item.expiresAt,
    // The name comes from the shared profile.
    ...(key.allEvents ? { attendeeName: item.attendeeName } : {})
  }))
});

async function findType(userId: string, eventId: string, id: string) {
  const data = await ticketDashboard(userId, eventId);
  const row = data.tickets.find((item) => item.id === id);
  if (!row) throw new OperationError(404);
  return { row, event: data.event };
}

async function readType(userId: string, eventId: string, id: string, key: ApiKeyPrincipal) {
  return ticketType((await findType(userId, eventId, id)).row, key);
}

function needAttendees(key: ApiKeyPrincipal, access: Access) {
  if (!grants(key.scopes, 'attendees', access))
    throw new OperationError(403, `This also needs the attendees:${access} permission.`);
}

/** An event key names people only by their registration, so it cannot probe the directory. */
function refuseProfiles(key: ApiKeyPrincipal, body: Body, fields: string[]) {
  if (!key.allEvents && fields.some((field) => field in body))
    throw new OperationError(
      403,
      'A key limited to events names the person by registrationId. Register them first.'
    );
}

const typeExample = {
  id: sample.ticketType,
  revision: 0,
  categoryId: sample.category,
  allocationId: sample.allocation,
  name: 'Visitor pass',
  description: 'Entry to the exhibition floor.',
  colour: '#0b686e',
  pricing: 'PAID',
  price: '50',
  currency: 'USD',
  taxMode: 'EXCLUSIVE',
  taxLabel: 'VAT',
  taxRate: '5',
  inventory: 500,
  minPurchase: 1,
  maxPurchase: 10,
  maxPerAttendee: 1,
  salesStart: '2027-01-15T09:30',
  salesEnd: '2027-03-12T18:00',
  validFrom: '2027-03-12',
  validThrough: '2027-03-13',
  benefits: 'Both days.',
  terms: '',
  cancellationPolicy: '',
  approvalRequired: false,
  transferEligible: false,
  waitlistEligible: false,
  visibility: 'PUBLIC',
  control: 'OPEN',
  status: 'AVAILABLE',
  reason: 'Available for issuance',
  issued: 12,
  held: 2,
  salesStartAt: sample.time,
  salesEndAt: '2027-03-12T14:00:00.000Z',
  credentials: [{ id: sample.credential, expiresAt: null, attendeeName: null }]
};

const typeFields: Param[] = [
  str('categoryId', 'A category from List ticket categories. null for none.'),
  str('allocationId', 'An allocation from Get capacity. null for none.'),
  str('description', 'Up to 8000 characters.'),
  str('colour', 'Six-digit hex colour, such as #0b686e.'),
  str('pricing', 'FREE or PAID. Defaults to FREE.'),
  str('price', 'Decimal string. Zero for free tickets.'),
  str('currency', 'ISO 4217 code. Defaults to the event currency.'),
  str('taxMode', 'NONE, INCLUSIVE or EXCLUSIVE.'),
  str('taxLabel', 'Required with tax, up to 80 characters.'),
  str('taxRate', 'Required with tax. A decimal string from 0 to 100.'),
  int('minPurchase', 'Defaults to 1.'),
  int('maxPurchase', 'Defaults to 10.'),
  int('maxPerAttendee', 'Defaults to 1.'),
  str('salesStart', 'YYYY-MM-DDTHH:mm in the event timezone. Empty for no limit.'),
  str('salesEnd', 'YYYY-MM-DDTHH:mm in the event timezone. Empty for no limit.'),
  str('validFrom', 'YYYY-MM-DD, or empty.'),
  str('validThrough', 'YYYY-MM-DD, or empty.'),
  str('benefits', 'Up to 8000 characters.'),
  str('terms', 'Up to 8000 characters.'),
  str('cancellationPolicy', 'Up to 8000 characters.'),
  bool('approvalRequired', 'Whether staff approve each ticket.'),
  bool('transferEligible', 'Whether the ticket may be transferred.'),
  bool('waitlistEligible', 'Whether a waitlist is allowed.'),
  str('visibility', 'PUBLIC, HIDDEN, INVITE_ONLY, ACCESS_CODE or INTERNAL.'),
  str('control', 'DRAFT, OPEN or PAUSED.')
];

const stateActions = [
  ['open', 'OPEN', 'Open a ticket type', 'Puts a draft or paused ticket type on sale.'],
  ['pause', 'PAUSED', 'Pause a ticket type', 'Stops sales until the ticket type is opened again.'],
  [
    'archive',
    'ARCHIVED',
    'Archive a ticket type',
    'Retires a ticket type for good, revoking its links and codes and closing pending requests.'
  ]
] as const;

const stateOperations: Operation[] = stateActions.map(([verb, control, title, summary]) => ({
  id: verb + '-ticket-type',
  title,
  method: 'POST',
  path: '/events/{eventId}/ticket-types/{ticketTypeId}/' + verb,
  access: 'write',
  summary,
  body: [revision],
  example: { body: { revision: 0 } },
  response: { ...typeExample, control, revision: 1 },
  errors: [[409, 'The ticket type changed since that revision, or is archived.']],
  run: async ({ key, userId, params, body }) => {
    await updateTickets(userId, params.eventId, 'state', {
      id: params.ticketTypeId,
      revision: (body as Body).revision,
      control
    });
    return readType(userId, params.eventId, params.ticketTypeId, key);
  }
}));

const capacityExample = {
  capacity: 5000,
  registered: 120,
  reserved: 3,
  dailyCapacity: 5000,
  holdMinutes: 10,
  lowStockPercent: 10,
  cancellationPolicy: 'RELEASE',
  publicCheckout: false,
  keptAfterCancellation: 0,
  days: [{ day: '2027-03-12', override: null, capacity: 5000, registered: 110, reserved: 3 }],
  allocations: [
    {
      id: sample.allocation,
      name: 'Sponsors',
      capacity: 500,
      counting: 'PER_DAY',
      isDefault: false,
      registered: 40,
      reserved: 0
    }
  ],
  alerts: [{ label: 'Visitor pass tickets', level: 'LOW', left: 8 }]
};
const allocationExample = capacityExample.allocations[0];

async function readCapacity(userId: string, eventId: string) {
  const { event, capacity } = await ticketDashboard(userId, eventId);
  return {
    capacity: event.capacity,
    registered: event.registered,
    reserved: capacity.held,
    dailyCapacity: capacity.dailyCapacity,
    holdMinutes: capacity.holdMinutes,
    lowStockPercent: capacity.lowStockPercent,
    cancellationPolicy: capacity.cancellationPolicy,
    publicCheckout: capacity.publicCheckout,
    keptAfterCancellation: capacity.kept,
    days: capacity.days.map((row) => ({
      day: row.day,
      override: row.override,
      capacity: row.capacity,
      registered: row.used,
      reserved: row.held
    })),
    allocations: capacity.allocations.map((row) => ({
      id: row.id,
      name: row.name,
      capacity: row.capacity,
      counting: row.counting,
      isDefault: row.isDefault,
      registered: row.used,
      reserved: row.held
    })),
    alerts: capacity.alerts
  };
}

async function readAllocation(userId: string, eventId: string, id: string) {
  const { allocations } = await readCapacity(userId, eventId);
  const row = allocations.find((item) => item.id === id);
  if (!row) throw new OperationError(404);
  return row;
}

const allocationFields = (required: boolean): Param[] => [
  str('name', 'Up to 160 characters, unique in the event.', required),
  int('capacity', 'Places set aside.', required),
  str('counting', 'PER_DAY: this many on each day. EVENT: this many passes in total.', required),
  bool('isDefault', 'Whether registrations without a ticket count here. Defaults to false.')
];
const allocationErrors: [number, string][] = [
  [409, 'The name is taken.'],
  [409, 'More places are taken or set aside than a limit allows.']
];

const capacityOperations: Operation[] = [
  {
    id: 'list-capacity-movements',
    title: 'List capacity movements',
    method: 'GET',
    path: '/events/{eventId}/capacity/movements',
    access: 'read',
    summary: 'Returns recent event capacity movements without attendee details.',
    query: [
      str('cursor', 'The nextCursor of the previous page.'),
      str('scope', 'Reservation, Registration or Ticket stock.'),
      str('reason', 'One reason, such as RESERVE, EXPIRE or RETAIN.'),
      str('from', 'Only movements at or after this RFC 3339 time.'),
      str('to', 'Only movements at or before this RFC 3339 time.')
    ],
    response: {
      items: [
        {
          id: '218',
          reason: 'RESERVE',
          scope: 'Reservation',
          heldDelta: 1,
          committedDelta: 0,
          retainedDelta: 0,
          createdAt: '2027-03-12T12:00:00.000Z'
        }
      ],
      nextCursor: null
    },
    run: ({ userId, params, query }) => capacityList(userId, params.eventId, 'movements', query)
  },
  {
    id: 'list-waitlist-entries',
    title: 'List waitlist entries',
    method: 'GET',
    path: '/events/{eventId}/waitlist-entries',
    access: 'read',
    summary: 'Returns event waitlist entries in queue order without contact details.',
    query: [
      str('cursor', 'The nextCursor of the previous page.'),
      str('ticketTypeId', 'Only entries waiting for this ticket type.'),
      str('status', 'WAITING, OFFERED, CLAIMED, EXPIRED or CANCELLED.')
    ],
    response: {
      items: [
        {
          id: sample.entry,
          revision: 0,
          state: 'WAITING',
          ticketName: 'Visitor pass',
          joinedAt: '2027-03-12T12:00:00.000Z'
        }
      ],
      nextCursor: null
    },
    run: ({ userId, params, query }) => capacityList(userId, params.eventId, 'waitlist', query)
  },
  ...(['offer', 'cancel'] as const).map((action): Operation => ({
    id: action + '-waitlist-entry',
    title: action === 'offer' ? 'Offer a waitlist place' : 'Cancel a waitlist entry',
    method: 'POST',
    path: '/events/{eventId}/waitlist-entries/{entryId}/' + action,
    access: 'write',
    summary:
      action === 'offer'
        ? 'Reserves the next eligible place and queues an offer.'
        : 'Cancels a queued entry or releases its offered place.',
    body: [
      revision,
      str('reason', 'The reason saved in activity history.', true),
      str('requestId', 'A UUID for safely retrying this action.', true)
    ],
    example: {
      body: { revision: 0, reason: 'A place became available', requestId: sample.requestId }
    },
    response: { id: sample.entry, state: action === 'offer' ? 'OFFERED' : 'CANCELLED' },
    errors: [[409, 'The entry changed, or no offer can be made now.']],
    run: ({ userId, params, body }) =>
      updateTickets(userId, params.eventId, action + '-waitlist', {
        ...(body as Body),
        id: params.entryId
      })
  })),
  {
    id: 'release-retained-places',
    title: 'Release retained places',
    method: 'POST',
    path: '/events/{eventId}/capacity/release-retained',
    access: 'write',
    summary: 'Releases selected places retained after registration cancellation.',
    notes: ['Also needs the attendees:write permission.'],
    body: [
      list('registrationIds', 'Cancelled registrations whose places are still retained.', true),
      str('reason', 'The reason saved in activity history.', true),
      bool('confirm', 'Confirm that these places may go back on sale.', true),
      str('requestId', 'A UUID for safely retrying this action.', true)
    ],
    example: {
      body: {
        registrationIds: [sample.registration],
        reason: 'Release returned place',
        confirm: true,
        requestId: sample.requestId
      }
    },
    response: { released: 1 },
    errors: [[409, 'Some of the selected places are not retained.']],
    run: ({ key, userId, params, body }) => {
      needAttendees(key, 'write');
      return updateTickets(userId, params.eventId, 'release-retained', body);
    }
  },
  {
    id: 'get-ticket-capacity',
    title: 'Get capacity',
    method: 'GET',
    path: '/events/{eventId}/ticket-capacity',
    access: 'read',
    summary: 'Returns the limits, how full they are now, and anything running low.',
    notes: [
      'For an allocation counted per day, registered is its fullest day.',
      'registered counts people. A day or allocation also counts places kept after cancellation.'
    ],
    response: capacityExample,
    run: ({ userId, params }) => readCapacity(userId, params.eventId)
  },
  {
    id: 'set-ticket-capacity',
    title: 'Set capacity limits',
    method: 'PUT',
    path: '/events/{eventId}/ticket-capacity',
    access: 'write',
    summary: 'Changes the limits and reservation settings you send and leaves the rest.',
    body: [
      int('capacity', 'Total registrations, or null for no limit.'),
      int('dailyCapacity', 'Venue places on each event day, or null for no limit.'),
      list('days', 'Days that differ, each {day, capacity}. Replaces all of them.'),
      int('holdMinutes', 'How long a reservation lasts, 1 to 1440.'),
      int('lowStockPercent', 'Warn when this share or less is left, 0 to 100.'),
      str('cancellationPolicy', 'RELEASE frees a cancelled place. KEEP holds it until released.'),
      bool('publicCheckout', 'Whether visitors can register for free tickets themselves.')
    ],
    example: { body: { capacity: 5000, dailyCapacity: 5000 } },
    response: capacityExample,
    errors: [[409, 'A limit is lower than what is already taken or set aside.']],
    run: async ({ userId, params, body }) => {
      await updateTickets(userId, params.eventId, 'capacity', body);
      return readCapacity(userId, params.eventId);
    }
  },
  {
    id: 'release-cancelled-places',
    title: 'Release cancelled places',
    method: 'POST',
    path: '/events/{eventId}/ticket-capacity/release',
    access: 'write',
    summary: 'Gives back every place and ticket kept after cancellation.',
    response: { released: 2 },
    run: async ({ userId, params }) => {
      const result = (await updateTickets(userId, params.eventId, 'release-kept', {})) as {
        id: string;
        released: number;
      };
      return { released: result.released };
    }
  },
  {
    id: 'create-allocation',
    title: 'Create an allocation',
    method: 'POST',
    path: '/events/{eventId}/allocations',
    access: 'write',
    status: 201,
    summary: 'Sets part of the venue aside, such as for sponsors or staff.',
    body: allocationFields(true),
    example: { body: { name: 'Sponsors', capacity: 500, counting: 'PER_DAY' } },
    response: allocationExample,
    errors: allocationErrors,
    run: async ({ userId, params, body }) => {
      const saved = (await updateTickets(userId, params.eventId, 'allocation', {
        ...(body as Body),
        id: undefined
      })) as { id: string };
      return readAllocation(userId, params.eventId, saved.id);
    }
  },
  {
    id: 'update-allocation',
    title: 'Update an allocation',
    method: 'PATCH',
    path: '/events/{eventId}/allocations/{allocationId}',
    access: 'write',
    summary: 'Changes the fields you send and leaves the rest.',
    body: allocationFields(false),
    example: { body: { capacity: 600 } },
    response: allocationExample,
    errors: allocationErrors,
    run: async ({ userId, params, body }) => {
      const row = await readAllocation(userId, params.eventId, params.allocationId);
      await updateTickets(userId, params.eventId, 'allocation', {
        ...row,
        ...(body as Body),
        id: row.id
      });
      return readAllocation(userId, params.eventId, row.id);
    }
  },
  {
    id: 'delete-allocation',
    title: 'Delete an allocation',
    method: 'DELETE',
    path: '/events/{eventId}/allocations/{allocationId}',
    access: 'write',
    summary: 'Removes an allocation. Its ticket types stay, with no places set aside.',
    response: { id: sample.allocation },
    errors: [[409, 'Its places no longer fit without it.']],
    run: ({ userId, params }) =>
      updateTickets(userId, params.eventId, 'remove-allocation', { id: params.allocationId })
  }
];

const categoryExample = { id: sample.category, name: 'Visitors', position: 0 };
const categoryName = str('name', 'Up to 160 characters, unique in the event.', true);

const expiresAt = str('expiresAt', 'YYYY-MM-DDTHH:mm in the event timezone.');
const secretExample = {
  id: sample.credential,
  secret: 'https://expo.example.com/events/funded-expo-2027/tickets#token=YOUR_TOKEN'
};
const secretNotes = [
  'secret is returned only once. It is a link, or a code for an access-code ticket.',
  'A personal invitation also needs the attendees:write permission.'
];

async function makeSecret(userId: string, eventId: string, fields: Body) {
  const event = await ticketEvent(userId, eventId);
  return updateTickets(userId, eventId, 'credential', { ...fields, timezone: event.timezone });
}

export const ticketTypeGroup: Group = {
  id: 'ticket-types',
  title: 'Ticket types',
  description: 'What an event sells: ticket types, categories, capacity and private links.',
  resource: 'tickets',
  operations: [
    {
      id: 'list-ticket-types',
      title: 'List ticket types',
      method: 'GET',
      path: '/events/{eventId}/ticket-types',
      access: 'read',
      summary: 'Returns every ticket type with its live status, and the event capacity.',
      notes: [
        'credentials lists live links and codes, never their secrets.',
        'Personal invitations are listed only with the attendees:read permission.',
        'attendeeName is included only for keys that reach all events.'
      ],
      response: { capacity: 2000, registered: 120, items: [typeExample] },
      run: async ({ key, userId, params }) => {
        const data = await ticketDashboard(userId, params.eventId);
        return {
          capacity: data.event.capacity,
          registered: data.event.registered,
          items: data.tickets.map((row) => ticketType(row, key))
        };
      }
    },
    {
      id: 'create-ticket-type',
      title: 'Create a ticket type',
      method: 'POST',
      path: '/events/{eventId}/ticket-types',
      access: 'write',
      status: 201,
      summary: 'Creates a ticket type. It is a draft unless control says otherwise.',
      notes: ['Repeating a requestId returns the ticket type it created.'],
      body: [
        str('requestId', 'A new UUID for each ticket type.', true),
        str('name', 'Up to 160 characters.', true),
        int('inventory', 'Tickets that can be issued.', true),
        ...typeFields
      ],
      example: {
        body: {
          requestId: sample.requestId,
          name: 'Visitor pass',
          inventory: 500,
          control: 'OPEN'
        }
      },
      response: typeExample,
      errors: [[409, 'This requestId was used for different details.']],
      run: async ({ key, userId, params, body }) => {
        const event = await ticketEvent(userId, params.eventId);
        const saved = (await updateTickets(userId, params.eventId, 'save', {
          ...newTicket,
          currency: event.currency,
          ...(body as Body),
          timezone: event.timezone
        })) as { id: string };
        return readType(userId, params.eventId, saved.id, key);
      }
    },
    {
      id: 'update-ticket-type',
      title: 'Update a ticket type',
      method: 'PATCH',
      path: '/events/{eventId}/ticket-types/{ticketTypeId}',
      access: 'write',
      summary: 'Changes the fields you send and leaves the rest.',
      notes: ['Changing visibility revokes its links and codes.'],
      body: [
        revision,
        str('name', 'Up to 160 characters.'),
        int('inventory', 'Tickets that can be issued.'),
        ...typeFields
      ],
      example: { body: { revision: 0, inventory: 600 } },
      response: typeExample,
      errors: [
        [409, 'The ticket type changed since that revision, or is archived.'],
        [409, 'Inventory cannot be lower than tickets already issued.']
      ],
      run: async ({ key, userId, params, body }) => {
        const { row, event } = await findType(userId, params.eventId, params.ticketTypeId);
        await updateTickets(userId, params.eventId, 'save', {
          ...formFields(row),
          // An untaxed type stores 0, which must not stand in for a rate when tax is turned on.
          ...(row.taxMode === 'NONE' ? { taxRate: '' } : {}),
          ...(body as Body),
          id: row.id,
          timezone: event.timezone
        });
        return readType(userId, params.eventId, row.id, key);
      }
    },
    ...stateOperations,
    ...capacityOperations,
    {
      id: 'list-ticket-categories',
      title: 'List ticket categories',
      method: 'GET',
      path: '/events/{eventId}/ticket-categories',
      access: 'read',
      summary: 'Returns the categories in the order the public page shows them.',
      response: { items: [categoryExample] },
      run: async ({ userId, params }) => ({
        items: (await ticketDashboard(userId, params.eventId)).categories
      })
    },
    {
      id: 'create-ticket-category',
      title: 'Create a ticket category',
      method: 'POST',
      path: '/events/{eventId}/ticket-categories',
      access: 'write',
      status: 201,
      summary: 'Adds a category after the existing ones.',
      body: [categoryName],
      example: { body: { name: 'Visitors' } },
      response: { id: sample.category },
      errors: [[409, 'A category with this name already exists.']],
      run: ({ userId, params, body }) => updateTickets(userId, params.eventId, 'category', body)
    },
    {
      id: 'update-ticket-category',
      title: 'Rename a ticket category',
      method: 'PATCH',
      path: '/events/{eventId}/ticket-categories/{categoryId}',
      access: 'write',
      summary: 'Renames a category.',
      body: [categoryName],
      example: { body: { name: 'Trade visitors' } },
      response: { id: sample.category },
      errors: [[409, 'A category with this name already exists.']],
      run: ({ userId, params, body }) =>
        updateTickets(userId, params.eventId, 'category', {
          ...(body as Body),
          id: params.categoryId
        })
    },
    {
      id: 'delete-ticket-category',
      title: 'Delete a ticket category',
      method: 'DELETE',
      path: '/events/{eventId}/ticket-categories/{categoryId}',
      access: 'write',
      summary: 'Removes a category. Its ticket types stay, without a category.',
      response: { id: sample.category },
      run: ({ userId, params }) =>
        updateTickets(userId, params.eventId, 'remove-category', { id: params.categoryId })
    },
    {
      id: 'reorder-ticket-categories',
      title: 'Reorder ticket categories',
      method: 'POST',
      path: '/events/{eventId}/ticket-categories/reorder',
      access: 'write',
      summary: 'Sets the order of all categories.',
      body: [list('ids', 'Every category ID, in the order wanted.', true)],
      example: { body: { ids: [sample.category] } },
      response: { items: [categoryExample] },
      errors: [[409, 'The category list changed.']],
      run: async ({ userId, params, body }) => {
        await updateTickets(userId, params.eventId, 'reorder-categories', body);
        return { items: (await ticketDashboard(userId, params.eventId)).categories };
      }
    },
    {
      id: 'create-ticket-credential',
      title: 'Create a ticket link or code',
      method: 'POST',
      path: '/events/{eventId}/ticket-types/{ticketTypeId}/credentials',
      access: 'write',
      status: 201,
      summary: 'Creates private access to a hidden, invite-only or access-code ticket type.',
      notes: [
        ...secretNotes,
        'For invite-only tickets send registrationId, or attendeeId with an all-events key. A new invitation expires after 14 days.',
        'Retrying creates another one. Revoke any you do not use.'
      ],
      body: [
        str('registrationId', 'Invite the person holding this registration.'),
        str('attendeeId', 'Invite this profile. All-events keys only.'),
        expiresAt
      ],
      example: { body: { registrationId: sample.registration } },
      response: secretExample,
      errors: [[409, 'This ticket type cannot have private links or codes.']],
      run: ({ key, userId, params, body }) => {
        const fields = body as Body;
        refuseProfiles(key, fields, ['attendeeId']);
        if ('attendeeId' in fields || 'registrationId' in fields) needAttendees(key, 'write');
        return makeSecret(userId, params.eventId, { ...fields, ticketId: params.ticketTypeId });
      }
    },
    {
      id: 'rotate-ticket-credential',
      title: 'Rotate a ticket link or code',
      method: 'POST',
      path: '/events/{eventId}/ticket-types/{ticketTypeId}/credentials/{credentialId}/rotate',
      access: 'write',
      summary: 'Replaces a link or code. The old one stops working at once.',
      notes: secretNotes,
      body: [expiresAt],
      response: secretExample,
      errors: [[409, 'The credential changed, or was already revoked.']],
      run: ({ userId, params, body }) =>
        makeSecret(userId, params.eventId, {
          ...(body as Body),
          ticketId: params.ticketTypeId,
          rotateId: params.credentialId
        })
    },
    {
      id: 'revoke-ticket-credential',
      title: 'Revoke a ticket link or code',
      method: 'POST',
      path: '/events/{eventId}/ticket-types/{ticketTypeId}/credentials/{credentialId}/revoke',
      access: 'write',
      summary: 'Stops a link or code from working and closes requests waiting on it.',
      notes: ['A personal invitation also needs the attendees:write permission.'],
      response: { id: sample.credential },
      run: ({ userId, params }) =>
        updateTickets(userId, params.eventId, 'revoke', {
          id: params.credentialId,
          ticketId: params.ticketTypeId
        })
    }
  ]
};

const ticketExample = {
  id: sample.ticket,
  ticketTypeId: sample.ticketType,
  registrationId: sample.registration,
  ticketName: 'Visitor pass',
  attendeeName: 'Lee Wong',
  code: '9F2C41D0A7B34E5F8C1D2A3B4C5D6E7F'
};

const requestExample = {
  id: sample.ticketRequest,
  ticketTypeId: sample.ticketType,
  registrationId: sample.registration,
  ticketName: 'Speaker pass',
  pricing: 'FREE',
  attendeeName: 'Lee Wong',
  status: 'pending',
  reason: null
};

const listNotes = [
  'Also needs the attendees:read permission.',
  'A key limited to events gets the name captured at registration, or null before registration.'
];

async function holders(
  key: ApiKeyPrincipal,
  userId: string,
  eventId: string,
  kind: 'issuances' | 'requests',
  query: Record<string, string>
) {
  needAttendees(key, 'read');
  const result = await ticketList(userId, eventId, { ...query, kind }, 25, !key.allEvents);
  return { items: result.items, total: result.total, page: result.page, pageSize: 25 };
}

type Decision = { id: string; status: string; code?: string | null; reason?: string | null };

async function decide(userId: string, eventId: string, fields: Body) {
  return (await updateTickets(userId, eventId, 'decide', fields)) as Decision;
}

export const ticketGroup: Group = {
  id: 'tickets',
  title: 'Tickets',
  description: 'Who holds a ticket, and requests waiting for approval.',
  resource: 'tickets',
  operations: [
    {
      id: 'list-tickets',
      title: 'List issued tickets',
      method: 'GET',
      path: '/events/{eventId}/tickets',
      access: 'read',
      summary: 'Returns 25 issued tickets a page, newest first.',
      notes: listNotes,
      query: [int('page', 'Starts at 1.')],
      response: { items: [ticketExample], total: 1, page: 1, pageSize: 25 },
      run: ({ key, userId, params, query }) =>
        holders(key, userId, params.eventId, 'issuances', query)
    },
    {
      id: 'issue-ticket',
      title: 'Issue a ticket',
      method: 'POST',
      path: '/events/{eventId}/tickets',
      access: 'write',
      status: 201,
      summary: 'Gives a person a ticket and registers them, or queues the request for approval.',
      notes: [
        'Also needs the attendees:write permission.',
        'Name the person with registrationId. All-events keys can instead send attendeeId, or firstName and email for someone new.',
        'A key limited to events must register the person first with Register an attendee.',
        'status is issued or pending. code is null while pending.',
        'Repeating a requestId returns the same ticket.'
      ],
      body: [
        str('requestId', 'A new UUID for each ticket.', true),
        str('ticketTypeId', 'A ticket type of this event.', true),
        bool('complimentary', 'Must be true to issue a paid ticket, as no payment is taken.'),
        str('registrationId', 'An active registration for this event.'),
        str('attendeeId', 'All-events keys only.'),
        str('firstName', 'A new person. All-events keys only.'),
        str('lastName', 'All-events keys only.'),
        str('email', 'All-events keys only.'),
        str('token', 'An invitation link or its token.')
      ],
      example: {
        body: {
          requestId: sample.requestId,
          ticketTypeId: sample.ticketType,
          registrationId: sample.registration
        }
      },
      response: { id: sample.ticket, status: 'issued', code: ticketExample.code },
      errors: [
        [409, 'The person already has a ticket or request for this event.'],
        [409, 'The ticket type is not on sale, sold out, or the event is full.']
      ],
      run: async ({ key, userId, params, body }) => {
        needAttendees(key, 'write');
        const { ticketTypeId, complimentary = false, ...fields } = body as Body;
        refuseProfiles(key, fields, ['attendeeId', 'firstName', 'lastName', 'email']);
        const result = (await updateTickets(userId, params.eventId, 'issue', {
          ...fields,
          ticketId: ticketTypeId,
          complimentary
        })) as Decision;
        return { id: result.id, status: result.status, code: result.code ?? null };
      }
    },
    {
      id: 'exchange-ticket',
      title: 'Exchange a free ticket',
      method: 'POST',
      path: '/events/{eventId}/tickets/{ticketId}/exchange',
      access: 'write',
      summary: 'Replaces an issued free ticket atomically on its current registration.',
      notes: [
        'Also needs the attendees:write permission. The existing code stops working after the exchange commits.'
      ],
      body: [
        str('targetTicketTypeId', 'The new free ticket type in this event.', true),
        str('reason', 'The reason saved in activity history.', true),
        str('requestId', 'A UUID for safely retrying the exchange.', true)
      ],
      example: {
        body: {
          targetTicketTypeId: sample.ticketType,
          reason: 'Attendee requested another day',
          requestId: sample.requestId
        }
      },
      response: { id: sample.ticket, status: 'issued', code: ticketExample.code },
      errors: [[409, 'The source ticket changed or the target has no capacity.']],
      run: ({ key, userId, params, body }) => {
        needAttendees(key, 'write');
        const { targetTicketTypeId, reason, requestId } = body as Body;
        return updateTickets(userId, params.eventId, 'exchange', {
          id: params.ticketId,
          ticketId: targetTicketTypeId,
          reason,
          requestId
        });
      }
    },
    {
      id: 'void-ticket',
      title: 'Void a ticket',
      method: 'POST',
      path: '/events/{eventId}/tickets/{ticketId}/void',
      access: 'write',
      summary: 'Cancels an issued ticket and returns it to inventory.',
      notes: ['Also needs the attendees:write permission.', 'The registration stays.'],
      response: { id: sample.ticket },
      errors: [[409, 'Only an issued ticket can be voided.']],
      run: ({ key, userId, params }) => {
        needAttendees(key, 'write');
        return updateTickets(userId, params.eventId, 'void', { id: params.ticketId });
      }
    },
    {
      id: 'list-ticket-requests',
      title: 'List ticket requests',
      method: 'GET',
      path: '/events/{eventId}/ticket-requests',
      access: 'read',
      summary: 'Returns 25 requests a page: pending ones first, then declined and stale ones.',
      notes: listNotes,
      query: [int('page', 'Starts at 1.')],
      response: { items: [requestExample], total: 1, page: 1, pageSize: 25 },
      run: ({ key, userId, params, query }) =>
        holders(key, userId, params.eventId, 'requests', query)
    },
    {
      id: 'approve-ticket-request',
      title: 'Approve a ticket request',
      method: 'POST',
      path: '/events/{eventId}/ticket-requests/{ticketRequestId}/approve',
      access: 'write',
      summary: 'Issues the ticket that was waiting for approval.',
      notes: [
        'Also needs the attendees:write permission.',
        'If the request can no longer be honoured it is closed instead: status is stale and reason says why.',
        'A key limited to some events can approve only people already registered for the event.'
      ],
      body: [bool('complimentary', 'Must be true for a paid ticket.')],
      example: { body: { complimentary: true } },
      response: {
        id: sample.ticketRequest,
        status: 'issued',
        code: ticketExample.code,
        reason: null
      },
      errors: [
        [403, 'The person is not registered and the key does not reach all events.'],
        [409, 'The request was already resolved.'],
        [409, 'The ticket type is paused or sold out.']
      ],
      run: async ({ key, userId, params, body }) => {
        needAttendees(key, 'write');
        const result = await decide(userId, params.eventId, {
          ...(body as Body),
          id: params.ticketRequestId,
          approve: true
        });
        return {
          id: result.id,
          status: result.status,
          code: result.code ?? null,
          reason: result.reason ?? null
        };
      }
    },
    {
      id: 'decline-ticket-request',
      title: 'Decline a ticket request',
      method: 'POST',
      path: '/events/{eventId}/ticket-requests/{ticketRequestId}/decline',
      access: 'write',
      summary: 'Refuses a pending request and records why.',
      notes: ['Also needs the attendees:write permission.'],
      body: [str('reason', 'Up to 1000 characters.', true)],
      example: { body: { reason: 'Speaker places are full.' } },
      response: {
        id: sample.ticketRequest,
        status: 'declined',
        reason: 'Speaker places are full.'
      },
      errors: [[409, 'The request was already resolved.']],
      run: ({ key, userId, params, body }) => {
        needAttendees(key, 'write');
        return decide(userId, params.eventId, {
          ...(body as Body),
          id: params.ticketRequestId,
          approve: false
        });
      }
    }
  ]
};
