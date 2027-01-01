import { readDirectory, saveAttendee, mergeAttendees, addNote } from '@/features/attendees/records';
import { missing } from '@/features/attendees/common';
import { exportDirectory, importDirectory } from '@/features/attendees/transfer';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const GET = defineRoute<unknown>('signed-in', ({ params, query }, identity) =>
  params.operation === 'export'
    ? exportDirectory(identity.userId!, query)
    : readDirectory(identity.userId!, String(params.operation), query)
);
const post = (format: 'json' | 'multipart') =>
  defineRoute<unknown>(
    'signed-in',
    async ({ params, body, request }, identity) => {
      requireAppOrigin(request);
      const user = identity.userId!;
      switch (params.operation) {
        case 'save':
          return saveAttendee(user, body);
        case 'merge':
          return mergeAttendees(user, body);
        case 'note':
          return addNote(user, body);
        case 'preview':
        case 'import':
          return importDirectory(user, body, params.operation === 'import');
        default:
          return missing();
      }
    },
    format,
    5 * 1024 * 1024 + 128 * 1024
  );
const json = post('json'),
  multipart = post('multipart');
export const POST: typeof json = (request, context) =>
  (request.headers.get('content-type')?.startsWith('multipart/form-data') ? multipart : json)(
    request,
    context
  );
