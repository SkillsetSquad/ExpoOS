import { missing } from '@/features/attendees/common';
import { filterAnswers } from '@/features/forms/filters';
import {
  formVersions,
  getForm,
  listForms,
  previewForm,
  updateForm
} from '@/features/forms/service';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

const scope = (value: unknown) => (value === 'templates' ? null : input(recordId, value));

export const GET = defineRoute<unknown>('signed-in', ({ params, query }, { userId }) => {
  const eventId = scope(params.scope);
  if (params.operation === 'list') return listForms(userId!, eventId, query);
  if (params.operation === 'answers' && eventId) return filterAnswers(userId!, eventId, query);
  const { id, ...page } = query;
  const formId = input(recordId, id);
  if (params.operation === 'get') return getForm(userId!, eventId, formId);
  if (params.operation === 'versions' && eventId)
    return formVersions(userId!, eventId, formId, page);
  return missing();
});

export const POST = defineRoute<unknown>(
  'signed-in',
  ({ params, query, request, body }, { userId }) => {
    requireAppOrigin(request);
    const eventId = scope(params.scope);
    const id = params.operation === 'create' ? null : input(recordId, query.id);
    if (params.operation === 'preview' && eventId && id)
      return previewForm(userId!, eventId, id, body);
    return updateForm(userId!, eventId, String(params.operation), id, body);
  }
);
