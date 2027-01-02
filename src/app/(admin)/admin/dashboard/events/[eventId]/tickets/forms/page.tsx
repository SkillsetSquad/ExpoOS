import { notFound } from 'next/navigation';
import { FormsOrganizer } from '@/features/forms/organizer';
import { formsPage } from '@/features/forms/service';
import { enterEvent } from '@/features/workspace/access';

export const metadata = { title: 'Registration forms' };

export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const { user } = await enterEvent(eventId, 'tickets');
  const data = await formsPage(user.id, eventId);
  if (!data) notFound();
  return (
    <FormsOrganizer
      key={eventId}
      event={data.event}
      tickets={data.tickets}
      initialForms={data.forms}
      templates={data.templates}
    />
  );
}
