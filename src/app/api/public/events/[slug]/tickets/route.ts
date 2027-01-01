import { catalogue, ticketPublicHeaders, unlockTicket } from '@/features/tickets/public';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const GET = defineRoute('public', async ({ params }) => {
  const data = await catalogue(params.slug);
  const headers = { ...ticketPublicHeaders, 'Access-Control-Allow-Origin': '*' };
  return data
    ? Response.json(data, { headers })
    : Response.json({ error: 'Not found' }, { status: 404, headers });
});

export const POST = defineRoute(
  'public',
  ({ params, body, request }) => {
    requireAppOrigin(request);
    return unlockTicket(params.slug, body, request);
  },
  'json',
  undefined,
  4096
);
