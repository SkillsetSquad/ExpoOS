import { defineRoute } from '@/server/entrypoints';
import { ImageResult } from '@/server/entrypoint-policy';
import { requireAppOrigin } from '@/server/request-origin';
import { readImage, saveImage } from '@/features/workspace/event-media';
import { input, recordId } from '@/features/workspace/validation';

export const GET = defineRoute(
  'signed-in',
  async ({ params }, identity) =>
    new ImageResult(await readImage(identity.userId!, input(recordId, params.eventId), params.kind))
);

export const POST = defineRoute(
  'signed-in',
  async ({ params, body, request }, identity) => {
    requireAppOrigin(request);
    return saveImage(identity.userId!, input(recordId, params.eventId), params.kind, body);
  },
  'multipart'
);
