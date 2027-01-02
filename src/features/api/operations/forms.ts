import 'server-only';
import { defaultDefinition } from '@/features/forms/definition';
import { filterAnswers } from '@/features/forms/filters';
import {
  formVersions,
  getForm,
  listForms,
  previewForm,
  updateForm
} from '@/features/forms/service';
import {
  after,
  obj,
  revision,
  sample,
  str,
  type Call,
  type Group,
  type Operation,
  type Param
} from '../define';

const title = 'Registration questions';
const formId = sample.form;
const versionId = sample.formVersion;
const definition = {
  ...defaultDefinition(title),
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
};
const form = {
  id: formId,
  title,
  revision: 1,
  archived: false,
  definition: { ...definition, fields: [] }
};
const version = {
  id: versionId,
  version: 1,
  schemaHash: '66a11a',
  publishedAt: sample.time,
  withdrawn: false
};
const request = str('requestId', 'A unique UUID. Reuse it only to repeat the same command.', true);
const titleParam = str('title', 'A title up to 160 characters.', true);
const reason = str('reason', 'Reason for the change, up to 160 characters.', true);
const status = str('status', 'Filter by active, draft or archived.');
const errors: [number, string][] = [
  [409, 'Stale revision, closed state, or changed request ID payload.']
];
const ticket = str('ticketTypeId', 'A ticket in this event. Omit for the event-wide scope.');
const published = { ...version, revision: 2 };

const read = (
  id: string,
  verb: string,
  url: string,
  summary: string,
  response: object,
  run: Operation['run'],
  query?: Param[]
): Operation => ({
  id,
  title: verb,
  path: url,
  method: 'GET',
  access: 'read',
  summary,
  response,
  run,
  query
});

function operations(template: boolean): Operation[] {
  const path = template ? '/form-templates' : '/events/{eventId}/forms';
  const entry = path + '/{formId}';
  const scope = (call: Call) => (template ? null : call.params.eventId);
  const name = template ? 'template' : 'form';
  const write = (
    id: string,
    operation: string,
    verb: string,
    method: 'POST' | 'PATCH',
    url: string,
    summary: string,
    body: Param[],
    example: Record<string, unknown>,
    response: object,
    status?: 201
  ): Operation => ({
    id,
    title: verb,
    path: url,
    method,
    access: 'write',
    summary,
    body,
    example: { body: example },
    response,
    errors,
    status,
    run: (call) =>
      updateForm(call.userId, scope(call), operation, call.params.formId ?? null, call.body)
  });
  const shared = [
    read(
      'list-' + name + 's',
      'List ' + name + 's',
      path,
      'Returns scoped forms and their active bindings.',
      {
        items: [{ id: formId, title, revision: 1, archived: false, bindings: [] }],
        nextCursor: null
      },
      (call) => listForms(call.userId, scope(call), call.query),
      [after, status, ...(template ? [] : [ticket])]
    ),
    read(
      'get-' + name,
      'Get a ' + name,
      entry,
      'Returns a draft definition and its revision.',
      form,
      (call) => getForm(call.userId, scope(call), call.params.formId)
    ),
    write(
      'create-' + name,
      'create',
      'Create a ' + name,
      'POST',
      path,
      'Creates a scoped draft.',
      [
        request,
        titleParam,
        ...(template
          ? []
          : [str('templateId', 'An organization template. Requires an all-events key.')])
      ],
      { title, requestId: sample.requestId },
      { ...form, definition: defaultDefinition(title), revision: 0 },
      201
    ),
    write(
      'save-' + name,
      'draft',
      'Save a ' + name + ' draft',
      'PATCH',
      template ? entry : entry + '/draft',
      'Saves a draft without altering published definitions.',
      [
        request,
        revision,
        obj('definition', 'Title and ordered sections and fields with stable keys.', true)
      ],
      { definition, revision: 0, requestId: sample.requestId },
      form
    ),
    write(
      'duplicate-' + name,
      'duplicate',
      'Duplicate a ' + name,
      'POST',
      entry + '/duplicate',
      'Copies the current draft to a separate form.',
      [request, revision, titleParam],
      { title, revision: 1, requestId: sample.requestId },
      { ...form, revision: 0 },
      201
    ),
    write(
      'archive-' + name,
      'archive',
      'Archive a ' + name,
      'POST',
      entry + '/archive',
      'Stops new reservations from receiving this form while preserving existing pins.',
      [request, revision, reason],
      { reason: 'Season ended', revision: 1, requestId: sample.requestId },
      { ...form, archived: true, revision: 2 }
    )
  ];
  if (template) return shared;

  const answerFilter = read(
    'filter-answers',
    'Filter registrations by answers',
    path + '/answers',
    'Returns event registration IDs matching an approved versioned field. Requires attendees:read as well.',
    {
      items: [{ id: 'cm5fms0000000000000000001', registrationId: sample.registration }],
      nextCursor: null
    },
    (call) => filterAnswers(call.userId, call.params.eventId, call.query),
    [
      str('versionId', 'The immutable publication ID.', true),
      str('field', 'The indexed field key.', true),
      str('value', 'A typed choice key, date, number, or boolean encoded as text.', true),
      str('op', 'eq, or gt/lt for numbers and dates.'),
      after
    ]
  );
  answerFilter.example = { query: { versionId, field: 'meal', value: 'vegetarian' } };

  return [
    ...shared,
    write(
      'publish-form',
      'publish',
      'Publish a form',
      'POST',
      entry + '/publish',
      'Validates the question graph and binds an immutable version for future reservations.',
      [request, revision, ticket],
      { revision: 1, requestId: sample.requestId },
      published
    ),
    write(
      'withdraw-version',
      'withdraw',
      'Withdraw a publication',
      'POST',
      entry + '/withdraw',
      'Withdraws a version and releases live reservations that pinned it.',
      [request, revision, reason, str('versionId', 'A published version of this form.', true)],
      { revision: 2, requestId: sample.requestId, versionId, reason: 'Incorrect questions' },
      { ...published, withdrawn: true, revision: 3 }
    ),
    read(
      'list-versions',
      'List published versions',
      entry + '/versions',
      'Returns immutable versions in descending order.',
      { items: [{ ...version, definition, bindings: [null] }], nextCursor: null },
      (call) => formVersions(call.userId, call.params.eventId, call.params.formId, call.query),
      [after]
    ),
    {
      id: 'preview-form',
      title: 'Preview a form',
      method: 'POST',
      path: entry + '/preview',
      access: 'read',
      summary: 'Evaluates draft visibility and validates sample answers.',
      body: [obj('answers', 'Optional answers by field key.')],
      example: { body: { answers: { meal: 'vegetarian' } } },
      response: { visible: ['meal'], fieldErrors: [] },
      run: (call) => previewForm(call.userId, call.params.eventId, call.params.formId, call.body)
    },
    answerFilter
  ];
}

export const formGroup: Group = {
  id: 'forms',
  title: 'Registration forms',
  description: 'Configure and publish event and ticket questions.',
  resource: 'forms',
  operations: operations(false)
};
export const formTemplateGroup: Group = {
  id: 'form-templates',
  title: 'Form templates',
  description: 'Manage organization-wide reusable registration drafts.',
  resource: 'forms',
  operations: operations(true)
};
