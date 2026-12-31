import { EventDirectory } from '@/features/workspace/components/event-directory';
import { managedEvents } from '@/features/workspace/event-data';

export const metadata = { title: 'Events' };

export default async function EventsPage() {
  return <EventDirectory {...await managedEvents()} />;
}
