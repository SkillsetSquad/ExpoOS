import 'server-only';
import { updateTickets } from '@/features/tickets/dashboard';
import { reservationForms, reservationList } from '@/features/tickets/holds';
import { OperationError } from '@/server/entrypoint-policy';
import type { ApiKeyPrincipal } from '../keys';
import { grants } from '../scopes';
import { bool, int, list, sample, str, type Group } from '../define';

type Body = Record<string, unknown>;

const example = {
  id: sample.reservation,
  ticketTypeId: sample.ticketType,
  status: 'reserved',
  expiresAt: sample.time
};

function needAttendees(key: ApiKeyPrincipal) {
  if (!grants(key.scopes, 'attendees', 'write'))
    throw new OperationError(403, 'This also needs the attendees:write permission.');
}

export const reservationGroup: Group = {
  id: 'reservations',
  title: 'Reservations',
  description: 'Places set aside while your own checkout or payment is in progress.',
  resource: 'tickets',
  operations: [
    {
      id: 'list-reservations',
      title: 'List reservations',
      method: 'GET',
      path: '/events/{eventId}/reservations',
      access: 'read',
      summary: 'Returns 25 running reservations a page, newest first.',
      query: [int('page', 'Starts at 1.')],
      response: { items: [example], total: 1, page: 1, pageSize: 25 },
      run: async ({ userId, params, query }) => ({
        ...(await reservationList(userId, params.eventId, query)),
        pageSize: 25
      })
    },
    {
      id: 'create-reservation',
      title: 'Create a reservation',
      method: 'POST',
      path: '/events/{eventId}/reservations',
      access: 'write',
      status: 201,
      summary: 'Holds one place while a buyer checks out.',
      notes: [
        'One reservation is one ticket for one person. Make one for each ticket.',
        'It counts against every limit until it is confirmed, released, or expiresAt passes.',
        'The event setting holdMinutes sets how long it lasts.',
        'Repeating a requestId returns the same reservation.'
      ],
      body: [
        str('requestId', 'A new UUID for each reservation.', true),
        str('ticketTypeId', 'A ticket type of this event.', true)
      ],
      example: { body: { requestId: sample.requestId, ticketTypeId: sample.ticketType } },
      response: example,
      errors: [
        [409, 'The ticket type is not on sale, sold out, full, or needs approval.'],
        [409, 'The reservation made with this requestId has expired or was released.']
      ],
      run: ({ userId, params, body }) => {
        const { ticketTypeId, requestId } = body as Body;
        return updateTickets(userId, params.eventId, 'reserve', {
          ticketId: ticketTypeId,
          requestId
        });
      }
    },
    {
      id: 'get-reservation-forms',
      title: 'Get reservation forms',
      method: 'GET',
      path: '/events/{eventId}/reservations/{reservationId}/forms',
      access: 'read',
      summary: 'Returns the immutable form definitions pinned by this running reservation.',
      notes: ['Server-assigned hidden values are left out.'],
      response: {
        items: [
          {
            versionId: sample.formVersion,
            definition: {
              title: 'Registration questions',
              sections: [{ key: 'questions', title: 'Questions' }],
              fields: [
                {
                  key: 'meal',
                  section: 'questions',
                  type: 'dropdown',
                  label: 'Meal',
                  required: true,
                  filterable: true,
                  options: [{ key: 'vegetarian', label: 'Vegetarian' }]
                }
              ]
            }
          }
        ]
      },
      run: ({ userId, params }) => reservationForms(userId, params.eventId, params.reservationId)
    },
    {
      id: 'confirm-reservation',
      title: 'Confirm a reservation',
      method: 'POST',
      path: '/events/{eventId}/reservations/{reservationId}/confirm',
      access: 'write',
      summary: 'Issues the reserved ticket and registers its holder.',
      notes: [
        'Also needs the attendees:write permission.',
        'Name the holder with registrationId, or with firstName and email.',
        'A paid ticket needs paymentReference once you have taken the payment, or complimentary.',
        'Confirming again for the same person returns the same ticket.',
        'Send answers when Get reservation forms returns required questions.'
      ],
      body: [
        list('answers', 'Pinned form answers as {versionId, values} objects.'),
        str('registrationId', 'An active registration for this event.'),
        str('firstName', 'The holder, when there is no registrationId.'),
        str('lastName', 'Optional.'),
        str('email', 'The holder, when there is no registrationId.'),
        bool('complimentary', 'Issue a paid ticket without payment.'),
        str('paymentReference', 'Your payment identifier, up to 160 characters.')
      ],
      example: { body: { firstName: 'Alex', email: 'alex@example.com' } },
      response: { id: sample.ticket, status: 'issued', code: '3F1C9A4E5B7D4E2A9C618A0D2F4B6E10' },
      errors: [
        [409, 'The reservation expired or was released.'],
        [409, 'The person already has a ticket or request for this event.']
      ],
      run: ({ key, userId, params, body }) => {
        needAttendees(key);
        return updateTickets(userId, params.eventId, 'confirm-reservation', {
          ...(body as Body),
          id: params.reservationId
        });
      }
    },
    {
      id: 'release-reservation',
      title: 'Release a reservation',
      method: 'POST',
      path: '/events/{eventId}/reservations/{reservationId}/release',
      access: 'write',
      summary: 'Gives the place back now, for an abandoned or failed checkout.',
      response: { ...example, status: 'released' },
      errors: [[409, 'The reservation is already confirmed.']],
      run: ({ userId, params }) =>
        updateTickets(userId, params.eventId, 'release-reservation', { id: params.reservationId })
    }
  ]
};
