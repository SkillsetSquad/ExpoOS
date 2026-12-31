import Link from 'next/link';
import { PageHeader } from '@/components/layout/page-header';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { eventPath } from '@/features/workspace/model';
import { dueLabel, formatRupees, sampleAttendees, sampleLeads } from '../data/sample';
import { CheckInProgress } from './checkin-progress';
import { PipelineRoad } from './pipeline-road';
import { SampleNotice } from './sample-notice';
import { DueTag, StageTag } from './stage-tag';

export function OverviewView({
  name,
  eventId,
  summary
}: {
  name: string;
  eventId: string;
  summary: React.ReactNode;
}) {
  const leadsPath = eventPath(eventId, 'leads');
  const followUps = sampleLeads
    .filter((item) => item.due <= 1 && item.stage !== 'booked')
    .toSorted((a, b) => a.due - b.due);
  const arrived = sampleAttendees.filter((person) => person.checkedInAt).length;

  return (
    <main className='space-y-4 p-4 md:p-6'>
      <PageHeader title='Dashboard' description={`Welcome, ${name}`} />
      {summary}
      <SampleNotice />
      <PipelineRoad leads={sampleLeads} leadsPath={leadsPath} />
      <div className='grid items-start gap-4 xl:grid-cols-[2fr_1fr]'>
        <section aria-labelledby='follow-ups' className='bg-card rounded-xl border'>
          <div className='flex items-center justify-between gap-3 border-b px-4 py-3'>
            <h2 id='follow-ups' className='font-bold'>
              Follow up now
            </h2>
            <Link
              className='text-primary text-sm font-semibold underline-offset-4 hover:underline'
              href={leadsPath}
            >
              All leads
            </Link>
          </div>
          <ul className='divide-y'>
            {followUps.map((item) => (
              <li
                key={item.id}
                className='grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm md:grid-cols-[1fr_9rem_6rem_6rem]'
              >
                <div className='min-w-0'>
                  <p className='truncate font-semibold'>{item.company}</p>
                  <p className='text-muted-foreground truncate text-xs'>
                    {item.contact} · {item.owner}
                  </p>
                </div>
                <span className='hidden md:inline'>
                  <StageTag stage={item.stage} />
                </span>
                <span className='hidden text-right tabular-nums md:inline'>
                  {formatRupees(item.value)}
                </span>
                <span className='justify-self-end'>
                  <DueTag days={item.due} label={dueLabel(item.due)} />
                </span>
                <div className='col-span-2 flex items-center justify-between gap-2 md:hidden'>
                  <StageTag stage={item.stage} />
                  <span className='tabular-nums'>{formatRupees(item.value)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby='door' className='bg-card space-y-4 rounded-xl border p-4'>
          <h2 id='door' className='font-bold'>
            At the door
          </h2>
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
