import 'server-only';
import { active, fields } from '@/features/attendees/common';
import {
  addNote,
  listAttendees,
  mergeAttendees,
  readDirectory,
  saveAttendee
} from '@/features/attendees/records';
import type { Person, Profile, SaveResult } from '@/features/attendees/api';
import { exportDirectory, importDirectory } from '@/features/attendees/transfer';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import {
  apiUrl,
  bool,
  duplicateResponse,
  file,
  int,
  list,
  revision,
  sample,
  str,
  type Group,
  type Param
} from '../define';

const person = ({ photo, ...row }: Person) => ({
  ...row,
  photoUrl: photo ? apiUrl('/attendees/' + row.id + '/photo') : null
});

async function profile(userId: string, id: string) {
  const result = (await readDirectory(userId, 'profile', { id })) as Profile;
  return {
    person: person(result.person),
    registrations: result.registrations,
    notes: result.notes,
    activity: result.activity
  };
}

const personExample = {
  id: sample.attendee,
  firstName: 'Lee',
  lastName: 'Wong',
  email: 'lee@example.com',
  phone: '+971501234567',
  country: 'United Arab Emirates',
  state: '',
  city: 'Dubai',
  company: 'Acme Markets',
  companyId: null,
  jobTitle: 'Trader',
  industry: 'Finance',
  socials: ['https://linkedin.com/in/lee'],
  tags: ['vip'],
  consent: true,
  source: 'Website',
  revision: 0,
  verified: false,
  createdAt: sample.time,
  updatedAt: sample.time,
  lastEvent: 'Funded Expo 2027',
  photoUrl: null
};

const personFields: Param[] = [
  str('lastName', 'Up to 160 characters.'),
  str('phone', 'With country code, such as +971501234567.'),
  str('country', 'Up to 160 characters.'),
  str('state', 'Up to 160 characters.'),
  str('city', 'Up to 160 characters.'),
  str('company', 'Company name as text.'),
  str('companyId', 'Link to a directory company. It overrides company.'),
  str('jobTitle', 'Up to 160 characters.'),
  str('industry', 'Up to 160 characters.'),
  list('socials', 'Up to 20 http or https URLs.'),
  list('tags', 'Up to 50 tags.'),
  bool('consent', 'True only if they agreed to marketing.'),
  str('source', 'Where they came from. Set once, on creation.'),
  bool('allowSimilar', 'Save despite a matching phone, or matching name and company.')
];

const filterParams: Param[] = [
  str('q', 'Matches name, company, email or phone.'),
  str('country', 'Contains.'),
  str('industry', 'Contains.'),
  str('tag', 'Exact tag.'),
  str('source', 'Exact source, ignoring case.'),
  str('eventId', 'Only people registered for this event.'),
  str('sort', 'name (default), createdAt, updatedAt or email.'),
  str('direction', 'asc (default) or desc.')
];

const exact = [409, 'Another profile has this email, or looks like the same person.'] as [
  number,
  string
];

async function currentFields(id: string) {
  const row = await getPrisma().attendee.findFirst({ where: { ...active, id } });
  if (!row) throw new OperationError(404);
  return fields.strip().parse(row);
}

async function save(userId: string, body: unknown) {
  const result: SaveResult = await saveAttendee(userId, body);
  return 'id' in result
    ? person(((await readDirectory(userId, 'profile', { id: result.id })) as Profile).person)
    : duplicateResponse(result.duplicates.map(person), 'allowSimilar');
}

const upload = [
  file('file', 'CSV or XLSX with firstName and email columns, up to 500 rows.', true)
];

export const attendeeGroup: Group = {
  id: 'attendees',
  title: 'Attendees',
  description: 'One profile per person, across every event.',
  resource: 'attendees',
  operations: [
    {
      id: 'list-attendees',
      title: 'List attendees',
      method: 'GET',
      path: '/attendees',
      access: 'read',
      summary: 'Returns 25 profiles a page.',
      query: [...filterParams, int('page', 'Starts at 1.')],
      example: { query: { q: 'lee', page: '1' } },
      response: { items: [personExample], total: 1, page: 1, pageSize: 25 },
      run: async ({ userId, query }) => {
        const { items, total } = await listAttendees(userId, query, false);
        return { items: items.map(person), total, page: Number(query.page ?? 1), pageSize: 25 };
      }
    },
    {
      id: 'get-attendee',
      title: 'Get an attendee',
      method: 'GET',
      path: '/attendees/{attendeeId}',
      access: 'read',
      summary: 'Returns the profile, registrations, notes and activity.',
      notes: ['The ID of a merged profile answers with the profile that replaced it.'],
      response: {
        person: personExample,
        registrations: [
          {
            id: sample.registration,
            eventId: sample.event,
            eventName: 'Funded Expo 2027',
            startDate: '2027-03-12',
            status: 'upcoming',
            registeredAt: sample.time,
            cancelledAt: null,
            source: 'Website',
            answers: [{ question: 'Diet', answer: 'Vegetarian' }],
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
            }
          }
        ],
        notes: [{ actor: 'Priya Shah', text: 'Speaker candidate.', kind: 'note', at: sample.time }],
        activity: [
          { actor: 'Priya Shah', text: 'Created profile', kind: 'activity', at: sample.time }
        ]
      },
      run: ({ userId, params }) => profile(userId, params.attendeeId)
    },
    {
      id: 'create-attendee',
      title: 'Create an attendee',
      method: 'POST',
      path: '/attendees',
      access: 'write',
      status: 201,
      summary: 'Adds a profile, and can register it for an event at the same time.',
      body: [
        str('firstName', 'Up to 160 characters.', true),
        str('email', 'Unique across profiles.', true),
        ...personFields,
        str('eventId', 'Also register for this event.')
      ],
      example: { body: { firstName: 'Lee', email: 'lee@example.com', source: 'Website' } },
      response: personExample,
      errors: [exact],
      run: ({ userId, body }) => save(userId, body)
    },
    {
      id: 'update-attendee',
      title: 'Update an attendee',
      method: 'PATCH',
      path: '/attendees/{attendeeId}',
      access: 'write',
      summary: 'Changes the fields you send. A new email clears consent and verification.',
      body: [revision, str('firstName', 'Up to 160.'), str('email', 'Unique.'), ...personFields],
      example: { body: { revision: 0, jobTitle: 'Head of trading' } },
      response: personExample,
      errors: [exact],
      run: async ({ userId, params: { attendeeId: id }, body }) => {
        const current = await currentFields(id);
        const changes = body as { company?: string; companyId?: string | null };
        // A new company name replaces the link, which would otherwise keep the old name.
        const unlink =
          'company' in changes && !('companyId' in changes) && changes.company !== current.company;
        return save(userId, { ...current, ...(unlink ? { companyId: null } : {}), ...changes, id });
      }
    },
    {
      id: 'get-attendee-photo',
      title: 'Download an attendee photo',
      method: 'GET',
      path: '/attendees/{attendeeId}/photo',
      access: 'read',
      summary: 'Returns the profile photo.',
      response: 'The image as image/webp.',
      run: ({ userId, params }) => readDirectory(userId, 'photo', { id: params.attendeeId })
    },
    {
      id: 'upload-attendee-photo',
      title: 'Upload an attendee photo',
      method: 'PUT',
      path: '/attendees/{attendeeId}/photo',
      access: 'write',
      multipart: true,
      summary: 'Adds or replaces the profile photo.',
      body: [file('photo', 'A still PNG, JPEG or WebP, up to 5 MB.', true), revision],
      response: personExample,
      run: async ({ userId, params: { attendeeId: id }, body }) => {
        const form = body as FormData;
        const details = {
          ...(await currentFields(id)),
          id,
          revision: Number(form.get('revision')),
          allowSimilar: true
        };
        form.set('details', JSON.stringify(details));
        return save(userId, form);
      }
    },
    {
      id: 'delete-attendee-photo',
      title: 'Delete an attendee photo',
      method: 'DELETE',
      path: '/attendees/{attendeeId}/photo',
      access: 'write',
      summary: 'Removes the profile photo.',
      query: [revision],
      example: { query: { revision: '1' } },
      response: personExample,
      run: async ({ userId, params: { attendeeId: id }, query }) =>
        save(userId, {
          ...(await currentFields(id)),
          id,
          revision: Number(query.revision),
          allowSimilar: true,
          removePhoto: true
        })
    },
    {
      id: 'add-attendee-note',
      title: 'Add an attendee note',
      method: 'POST',
      path: '/attendees/{attendeeId}/notes',
      access: 'write',
      status: 201,
      summary: 'Adds an internal note to a profile.',
      body: [str('text', 'Up to 5000 characters.', true)],
      example: { body: { text: 'Speaker candidate.' } },
      response: { id: sample.attendee },
      run: ({ userId, params, body }) =>
        addNote(userId, { ...(body as object), id: params.attendeeId })
    },
    {
      id: 'merge-attendees',
      title: 'Merge two attendees',
      method: 'POST',
      path: '/attendees/merge',
      access: 'write',
      summary: 'Moves the history of one profile into another. This cannot be undone.',
      body: [
        str('keepId', 'The profile that survives.', true),
        int('keepRevision', 'Its revision.', true),
        str('dropId', 'The profile merged away.', true),
        int('dropRevision', 'Its revision.', true),
        list('fromRight', 'Fields to take from dropId, such as ["phone"]. Send [] for none.', true)
      ],
      example: {
        body: {
          keepId: sample.attendee,
          keepRevision: 0,
          dropId: 'cm5att0000000000000000002',
          dropRevision: 0,
          fromRight: ['phone']
        }
      },
      response: { id: sample.attendee },
      run: ({ userId, body }) => mergeAttendees(userId, body)
    },
    {
      id: 'preview-import',
      title: 'Preview an import',
      method: 'POST',
      path: '/attendees/import-preview',
      access: 'write',
      multipart: true,
      summary: 'Checks a file without saving and returns the token that Import needs.',
      body: upload,
      response: {
        token: 'b2'.repeat(32),
        ready: 1,
        rows: [{ row: 2, name: 'Lee Wong', email: 'lee@example.com', issue: '' }]
      },
      run: ({ userId, body }) => importDirectory(userId, body, false)
    },
    {
      id: 'import-attendees',
      title: 'Import attendees',
      method: 'POST',
      path: '/attendees/import',
      access: 'write',
      multipart: true,
      status: 201,
      summary: 'Creates the rows of a previewed file that had no issue.',
      body: [...upload, str('token', 'From Preview an import, for the same file.', true)],
      response: { count: 1 },
      run: ({ userId, body }) => importDirectory(userId, body, true)
    },
    {
      id: 'export-attendees',
      title: 'Export attendees',
      method: 'GET',
      path: '/attendees/export',
      access: 'read',
      summary: 'Downloads every profile that matches the filters. The export is logged.',
      query: [...filterParams, str('format', 'csv (default) or xlsx.')],
      response: 'A CSV or XLSX file.',
      run: ({ userId, query }) => exportDirectory(userId, query)
    }
  ]
};
