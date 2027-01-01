import 'server-only';
import { changeRegistration, registerSubmission, roster } from '@/features/attendees/registrations';
import { OperationError } from '@/server/entrypoint-policy';
import { int, list, sample, str, type Group } from '../define';

const answers = [{ question: 'Diet', answer: 'Vegetarian' }];

export const registrationGroup: Group = {
  id: 'registrations',
  title: 'Registrations',
  description: 'Who is registered for one event. Use this from a registration form.',
  resource: 'attendees',
  operations: [
    {
      id: 'list-registrations',
      title: 'List registrations',
      method: 'GET',
      path: '/events/{eventId}/registrations',
      access: 'read',
      summary: 'Returns 25 registrations a page, newest first, including cancelled ones.',
      notes: [
        'email and snapshot are the details captured for this event.',
        'A key limited to events gets the captured names, and snapshot holds only firstName, lastName, email and company. q then searches only name and email.',
        'attendeeId is included only for keys that reach all events.'
      ],
      query: [str('q', 'Matches name, email or phone.'), int('page', 'Starts at 1.')],
      response: {
        items: [
          {
            id: sample.registration,
            firstName: 'Lee',
            lastName: 'Wong',
            cancelledAt: null,
            email: 'lee@example.com',
            registeredAt: sample.time,
            source: 'Website',
            answers,
            snapshot: {
              firstName: 'Lee',
              lastName: 'Wong',
              email: 'lee@example.com',
              phone: '',
              country: '',
              state: '',
              city: '',
              company: '',
              companyId: null,
              jobTitle: '',
              industry: '',
              socials: [],
              tags: [],
              consent: false,
              source: 'Website'
            },
            attendeeId: sample.attendee
          }
        ],
        total: 1,
        page: 1,
        pageSize: 25
      },
      run: async ({ key, userId, params, query }) => {
        const { items, total } = await roster(userId, params.eventId, query, !key.allEvents);
        return {
          // Listed field by field: what the dashboard roster shows is not automatically public.
          items: items.map((item) => ({
            id: item.id,
            // The profile may have been named by another event.
            firstName: key.allEvents ? item.firstName : item.snapshot?.firstName,
            lastName: key.allEvents ? item.lastName : item.snapshot?.lastName,
            cancelledAt: item.cancelledAt,
            email: key.allEvents ? item.email : item.snapshot?.email,
            registeredAt: item.registeredAt,
            source: item.source,
            answers: item.answers,
            // A registration can capture the whole shared profile, which holds more than this event.
            snapshot:
              key.allEvents || !item.snapshot
                ? item.snapshot
                : {
                    firstName: item.snapshot.firstName,
                    lastName: item.snapshot.lastName,
                    email: item.snapshot.email,
                    company: item.snapshot.company
                  },
            ...(key.allEvents ? { attendeeId: item.attendeeId } : {})
          })),
          total,
          page: Number(query.page ?? 1),
          pageSize: 25
        };
      }
    },
    {
      id: 'create-registration',
      title: 'Register an attendee',
      method: 'POST',
      path: '/events/{eventId}/registrations',
      access: 'write',
      status: 201,
      summary:
        'Registers a person by email. A known email reuses the profile, so nobody is duplicated.',
      notes: [
        'Send firstName and email, or attendeeId with attendeeRevision (all-events keys only).'
      ],
      body: [
        str('firstName', 'Required without attendeeId.'),
        str('lastName', 'Up to 160 characters.'),
        str('email', 'Required without attendeeId.'),
        str('attendeeId', 'Register an existing profile.'),
        int('attendeeRevision', 'The profile revision.'),
        str('source', 'Where the registration came from. Defaults to Manual.'),
        list('answers', 'Up to 50 objects of question and answer.')
      ],
      example: {
        body: {
          firstName: 'Lee',
          lastName: 'Wong',
          email: 'lee@example.com',
          source: 'Website',
          answers
        }
      },
      response: { id: sample.registration },
      errors: [
        [409, 'This person is already registered for the event.'],
        [409, 'Event capacity reached.']
      ],
      run: ({ key, userId, params, body }) => {
        const { attendeeId, attendeeRevision, ...submitted } = body as Record<string, unknown>;
        if (attendeeId === undefined) return registerSubmission(userId, params.eventId, submitted);
        // Registering any profile by ID would let an event key read people from other events.
        if (!key.allEvents)
          throw new OperationError(403, 'Only a key for all events can register by attendeeId.');
        return changeRegistration(userId, params.eventId, 'register', {
          ...submitted,
          id: attendeeId,
          revision: attendeeRevision
        });
      }
    },
    {
      id: 'cancel-registration',
      title: 'Cancel a registration',
      method: 'POST',
      path: '/events/{eventId}/registrations/{registrationId}/cancel',
      access: 'write',
      summary: 'Cancels a registration and keeps it in the history.',
      response: { id: sample.registration },
      run: ({ userId, params }) =>
        changeRegistration(userId, params.eventId, 'cancel', {
          registrationId: params.registrationId
        })
    }
  ]
};
