import { checkout } from '@/features/tickets/checkout';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const POST = defineRoute(
  'public',
  ({ params, body, request }) => {
    requireAppOrigin(request);
    return checkout(params.slug, params.operation, body, request);
  },
  'json',
  undefined,
  4096
);
