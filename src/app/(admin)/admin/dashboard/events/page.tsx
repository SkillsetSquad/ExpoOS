import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { EventForm } from '@/features/workspace/components/event-form';
import { panelClass } from '@/features/workspace/components/form-styles';
import { eventPath, organizationId } from '@/features/workspace/model';
import { isoDate } from '@/features/workspace/settings';
import { getPrisma } from '@/server/db/prisma';

export const metadata = { title: 'Events' };

export default async function EventsPage() {
  const {
    member: { organization }
  } = await requireWorkspaceManager();
  const events = await getPrisma().event.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  });
  return (
    <PageShell title='Events'>
      <div className='grid items-start gap-5 lg:grid-cols-2'>
        <section className={panelClass}>
          <h2 className='font-semibold'>New event</h2>
          <EventForm defaults={organization} />
        </section>
        <div className='grid gap-4'>
          {events.length === 0 && <p className='text-muted-foreground text-sm'>No events yet.</p>}
          {events.map((event) => (
            <section key={event.id} className={panelClass}>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <h2 className='font-semibold break-words'>{event.name}</h2>
                <Button
                  size='sm'
                  variant='ghost'
                  render={
                    <Link aria-label='Open workspace' href={eventPath(event.id, 'overview')} />
                  }
                >
                  Open workspace
                </Button>
              </div>
              <EventForm
                event={{
                  ...event,
                  startDate: isoDate(event.startDate),
                  endDate: isoDate(event.endDate)
                }}
                defaults={organization}
              />
            </section>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
