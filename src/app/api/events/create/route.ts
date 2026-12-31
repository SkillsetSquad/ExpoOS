import { createEventUploadLimit, createEventWithImages } from '@/features/workspace/event-media';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const POST = defineRoute(
  'signed-in',
  async ({ body, request }, identity) => {
    requireAppOrigin(request);
    return createEventWithImages(identity.userId!, body);
  },
  'multipart',
  createEventUploadLimit
);
