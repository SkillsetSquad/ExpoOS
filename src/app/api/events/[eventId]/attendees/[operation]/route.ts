import { roster, changeRegistration } from '@/features/attendees/registrations';
import { missing } from '@/features/attendees/common';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';
export const GET = defineRoute('signed-in', ({ params, query }, identity) =>
  params.operation === 'list'
    ? roster(identity.userId!, input(recordId, params.eventId), query)
    : missing()
);
export const POST = defineRoute(
  'signed-in',
  ({ params, body, request }, identity) => {
    requireAppOrigin(request);
    return changeRegistration(
      identity.userId!,
      input(recordId, params.eventId),
      String(params.operation),
      body
    );
  },
  'json',
  undefined,
  1024 * 1024
);
