import { PageShell } from '@/components/layout/page-shell';
import { DeliverablesBoard } from '@/features/deliverables/board';
import { listDeliveries } from '@/features/deliverables/service';
import { enterEvent } from '@/features/workspace/access';

type Props = { params: Promise<{ eventId: string }> };

export async function generateMetadata({ params }: Props) {
  const { eventId } = await params;
  const { event } = await enterEvent(eventId, 'deliverables');
  return { title: `Deliverables · ${event.name}` };
}

export default async function DeliverablesPage({ params }: Props) {
  const { eventId } = await params;
  const { event, user } = await enterEvent(eventId, 'deliverables');
  return (
    <PageShell title='Deliverables' description={event.name}>
      <DeliverablesBoard
        key={eventId}
        eventId={eventId}
        initial={await listDeliveries(user.id, eventId)}
      />
    </PageShell>
  );
}
