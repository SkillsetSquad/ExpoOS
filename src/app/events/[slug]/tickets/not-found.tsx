import { PageShell } from '@/components/layout/page-shell';

export default function TicketsNotFound() {
  return (
    <PageShell
      title='Tickets are not available'
      description='Check the link, or ask the event organizer. This event may not be published.'
    >
      {null}
    </PageShell>
  );
}
