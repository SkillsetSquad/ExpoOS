import { capacityList } from '@/features/tickets/capacity-operations';
import { missing } from '@/features/attendees/common';
import {
  ticketDashboard,
  ticketList,
  ticketPeople,
  updateTickets
} from '@/features/tickets/dashboard';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const GET = defineRoute<unknown>('signed-in', ({ params, query }, identity) => {
  const eventId = input(recordId, params.eventId);
  if (params.operation === 'movements' || params.operation === 'waitlist')
    return capacityList(identity.userId!, eventId, params.operation, query);
  if (params.operation === 'dashboard') return ticketDashboard(identity.userId!, eventId);
  if (params.operation === 'list') return ticketList(identity.userId!, eventId, query);
  if (params.operation === 'people') return ticketPeople(identity.userId!, eventId, query);
  return missing();
});

export const POST = defineRoute(
  'signed-in',
  ({ params, body, request }, identity) => {
    requireAppOrigin(request);
    return updateTickets(
      identity.userId!,
      input(recordId, params.eventId),
      String(params.operation),
      body
    );
  },
  'json'
);
