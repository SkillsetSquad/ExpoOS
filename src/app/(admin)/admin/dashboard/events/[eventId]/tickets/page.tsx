import Organizer from '@/features/tickets/organizer';
import { ticketDashboard } from '@/features/tickets/dashboard';
import { enterEvent } from '@/features/workspace/access';

export const metadata = { title: 'Tickets' };

export default async function Page({
  params,
  searchParams
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ attendee?: string }>;
}) {
  const { eventId } = await params;
  const { attendee } = await searchParams;
  const { user } = await enterEvent(eventId, 'tickets');
  const data = await ticketDashboard(user.id, eventId);
  return <Organizer key={eventId} data={data} initialAttendeeId={attendee} />;
}
