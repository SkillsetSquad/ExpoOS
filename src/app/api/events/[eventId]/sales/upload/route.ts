import { salesOperation } from '@/features/sales/service';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const POST = defineRoute(
  'signed-in',
  ({ params, body, request }, identity) => {
    requireAppOrigin(request);
    return salesOperation(identity.userId!, input(recordId, params.eventId), 'upload', body, true);
  },
  'multipart'
);
