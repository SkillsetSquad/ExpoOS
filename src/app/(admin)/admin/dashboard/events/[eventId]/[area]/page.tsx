import { notFound } from 'next/navigation';
import { CheckInView } from '@/features/crm/components/checkin-view';
import { LeadsView } from '@/features/crm/components/leads-view';
import { OverviewView } from '@/features/crm/components/overview-view';
import { enterEvent } from '@/features/workspace/access';
import { EventSummary } from '@/features/workspace/components/event-summary';
import { managedEvent } from '@/features/workspace/event-data';
import { eventAreas, type EventArea } from '@/features/workspace/model';

type EventPageProps = { params: Promise<{ eventId: string; area: string }> };

const areaTitles: Record<EventArea, string> = {
  overview: 'Dashboard',
  leads: 'Leads',
  'check-in': 'Check-in'
};

function requireEventArea(value: string): EventArea {
  const area = eventAreas.find((candidate) => candidate === value);
  if (!area) notFound();
  return area;
}

export async function generateMetadata({ params }: EventPageProps) {
  const { eventId, area } = await params;
  const page = requireEventArea(area);
  const { event } = await enterEvent(eventId, page);
  return { title: areaTitles[page] + ' · ' + event.name };
}

export default async function EventWorkspacePage({ params }: EventPageProps) {
  const { eventId, area } = await params;
  const page = requireEventArea(area);
  const { user, event } = await enterEvent(eventId, page);
  switch (page) {
    case 'overview':
      return (
        <OverviewView
          name={user.name}
          eventId={eventId}
          summary={event.canManage ? <EventSummary event={await managedEvent(eventId)} /> : null}
        />
      );
    case 'leads':
      return <LeadsView key={eventId} />;
    case 'check-in':
      return <CheckInView key={eventId} />;
  }
}
