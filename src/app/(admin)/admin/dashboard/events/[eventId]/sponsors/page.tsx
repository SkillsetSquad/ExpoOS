import { eventCompanies } from '@/features/companies/participation';
import type { EventCompanyListItem } from '@/features/event-companies/types';
import type { PagedResult } from '@/features/companies/components/types';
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
  const { event, user } = await enterEvent(eventId, 'companies');
  // The same shape the API sends, with dates as strings.
  const initial = JSON.parse(
    JSON.stringify(await eventCompanies(user.id, eventId, {}, 'sponsors'))
  ) as PagedResult<EventCompanyListItem>;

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
      initial={initial}
    />
  );
}
