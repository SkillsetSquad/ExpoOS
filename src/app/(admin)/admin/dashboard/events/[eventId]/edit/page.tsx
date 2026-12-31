import { EventForm } from '@/features/workspace/components/event-form';
import { countries } from '@/features/workspace/countries';
import { editorData } from '@/features/workspace/event-data';

export const metadata = { title: 'Edit event' };

export default async function EditEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  return <EventForm key={eventId} countries={countries} {...await editorData(eventId)} />;
}
