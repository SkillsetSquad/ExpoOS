import { changeDelivery, downloadEvidence, listDeliveries } from '@/features/deliverables/service';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const GET = defineRoute<unknown>('signed-in', ({ params, query }, identity) => {
  const eventId = input(recordId, params.eventId);
  if (query.file !== undefined)
    return downloadEvidence(identity.userId!, eventId, input(recordId, query.file));
  return listDeliveries(
    identity.userId!,
    eventId,
    query.companyId === undefined ? undefined : input(recordId, query.companyId)
  );
});
const post = (format: 'json' | 'multipart') =>
  defineRoute(
    'signed-in',
    ({ params, request, body }, identity) => {
      requireAppOrigin(request);
      return changeDelivery(identity.userId!, input(recordId, params.eventId), body);
    },
    format
  );
const json = post('json'),
  multipart = post('multipart');
export const POST: typeof json = (request, context) =>
  (request.headers.get('content-type')?.startsWith('multipart/form-data') ? multipart : json)(
    request,
    context
  );
