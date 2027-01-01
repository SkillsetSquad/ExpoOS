import { enterEvent } from '@/features/workspace/access';
import Roster from '@/features/attendees/roster';
import { roster } from '@/features/attendees/registrations';

export const metadata = { title: 'Event attendees' };
export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const { event, user } = await enterEvent(eventId, 'attendees');
  const initial = await roster(user.id, eventId, {});
  return <Roster key={eventId} eventId={eventId} eventName={event.name} initial={initial} />;
}
