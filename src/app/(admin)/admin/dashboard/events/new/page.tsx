import { EventForm } from '@/features/workspace/components/event-form';
import { countries } from '@/features/workspace/countries';
import { editorData } from '@/features/workspace/event-data';

export const metadata = { title: 'New event' };

export default async function NewEventPage() {
  return <EventForm countries={countries} {...await editorData()} />;
}
