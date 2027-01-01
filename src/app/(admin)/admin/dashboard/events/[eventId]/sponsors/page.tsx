import { enterEvent, workspaceAccess } from '@/features/workspace/access';
import { managesWorkspace } from '@/features/workspace/model';
import { EventCompaniesView } from '@/features/event-companies/components/event-companies-view';

type Props = { params: Promise<{ eventId: string }> };

export async function generateMetadata({ params }: Props) {
  const { eventId } = await params;
  const { event } = await enterEvent(eventId, 'companies');
  return { title: `Sponsors · ${event.name}` };
}

export default async function SponsorsPage({ params }: Props) {
  const { eventId } = await params;
  const { event } = await enterEvent(eventId, 'companies');

  // workspaceAccess is cached; calling it here adds no extra DB round-trip.
  const access = await workspaceAccess();
  const isManager = managesWorkspace(access.member?.role);

  return (
    <EventCompaniesView
      sponsors
      key={eventId}
      eventId={eventId}
      eventName={event.name}
      isManager={isManager}
    />
  );
}
