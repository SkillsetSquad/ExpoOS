import Link from 'next/link';
import { PageHeader } from '@/components/layout/page-header';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { eventPath } from '@/features/workspace/model';
import { sampleAttendees } from '../data/sample';
import { CheckInProgress } from './checkin-progress';
import { SalesOverview } from './leads-view';
import { SampleNotice } from './sample-notice';

export function OverviewView({
  salesAccess,
  name,
  eventId,
  summary
}: {
  salesAccess: boolean;
  name: string;
  eventId: string;
  summary: React.ReactNode;
}) {
  const arrived = sampleAttendees.filter((person) => person.checkedInAt).length;

  return (
    <main className='space-y-4 p-4 md:p-6'>
      <PageHeader title='Dashboard' description={`Welcome, ${name}`} />
      {summary}
      {salesAccess && <SalesOverview key={eventId} eventId={eventId} />}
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
