import Link from 'next/link';
import { AutoRefresh } from '@/components/auto-refresh';
import { PageHeader } from '@/components/layout/page-header';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Pipeline } from '@/features/sales/api';
import { eventPath } from '@/features/workspace/model';
import { sampleAttendees } from '../data/sample';
import { CheckInProgress } from './checkin-progress';
import { SalesOverview } from './sales-overview';
import { SampleNotice } from './sample-notice';

export function OverviewView({
  pipeline,
  name,
  eventId,
  summary
}: {
  /** Present when the person has Sales access to this event. */
  pipeline: Pipeline | null;
  name: string;
  eventId: string;
  summary: React.ReactNode;
}) {
  const arrived = sampleAttendees.filter((person) => person.checkedInAt).length;

  return (
    <main className='space-y-4 p-4 md:p-6'>
      <PageHeader title='Dashboard' description={`Welcome, ${name}`} />
      {summary}
      {pipeline && (
        <>
          <SalesOverview eventId={eventId} pipeline={pipeline} />
          <AutoRefresh seconds={60} />
        </>
      )}
      <div>
        <section aria-labelledby='door' className='bg-card space-y-4 rounded-xl border p-4'>
          <h2 id='door' className='font-bold'>
            At the door
          </h2>
          <SampleNotice />
          <CheckInProgress arrived={arrived} total={sampleAttendees.length} />
          <Link
            className={cn(buttonVariants({ size: 'lg' }), 'w-full')}
            href={eventPath(eventId, 'check-in')}
          >
            Open check-in
          </Link>
        </section>
      </div>
    </main>
  );
}
