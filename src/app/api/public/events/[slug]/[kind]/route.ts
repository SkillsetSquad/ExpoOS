import { defineRoute } from '@/server/entrypoints';
import { publicEvent } from '@/features/workspace/public-event';

export const GET = defineRoute('public', async ({ params }) =>
  publicEvent(params.slug, params.kind)
);
