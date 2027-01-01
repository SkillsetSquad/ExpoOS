import Link from 'next/link';
import type { Pipeline } from '@/features/sales/api';
import { dueBucket, eventLocal, stageTotals } from '@/features/sales/values';
import { eventPath } from '@/features/workspace/model';
import { cn } from '@/lib/utils';

const row = 'flex min-h-11 items-center justify-between gap-3 border-b text-sm last:border-0';
const heading = 'font-semibold text-primary';
const more = 'flex min-h-11 items-center text-sm text-primary underline';

/** The dashboard's pipeline totals and next follow-ups. Rendered on the server. */
export function SalesOverview({ eventId, pipeline }: { eventId: string; pipeline: Pipeline }) {
  const leads = eventPath(eventId, 'leads');
  const { timezone, manager, memberId } = pipeline;
  const stages = pipeline.stages.filter((stage) => stage.outcome === 'OPEN');
  const deals = pipeline.deals.filter((deal) => stages.some((s) => s.id === deal.stageId));
  const followUps = (manager ? deals : deals.filter((d) => d.salespersonId === memberId))
    .flatMap((deal) => (deal.dueAt ? [{ ...deal, dueAt: deal.dueAt }] : []))
    .toSorted((a, b) => a.dueAt.localeCompare(b.dueAt))
    .slice(0, 6);
  return (
    <div className='grid gap-4 md:grid-cols-2'>
      <div className='bg-card border rounded-xl p-4 space-y-2'>
        <div className='flex justify-between items-center'>
          <h2 className={heading}>Pipeline</h2>
          <Link href={leads} className={more}>
            Open CRM
          </Link>
        </div>
        {stages.map((stage) => {
          const inStage = deals.filter((deal) => deal.stageId === stage.id);
          return (
            <Link key={stage.id} href={`${leads}?stageId=${stage.id}`} className={row}>
              <span>{stage.name}</span>
              <span className='text-muted-foreground'>
                {inStage.length} · {stageTotals(inStage)}
              </span>
            </Link>
          );
        })}
      </div>
      <div className='bg-card border rounded-xl p-4 space-y-2'>
        <div className='flex justify-between items-center'>
          <h2 className={heading}>Follow-ups</h2>
          <Link href={leads} className={more}>
            View all
          </Link>
        </div>
        {followUps.length === 0 && <p className='text-sm text-muted-foreground'>Nothing due.</p>}
        {followUps.map((deal) => {
          const due = dueBucket(deal.dueAt, timezone);
          return (
            <Link
              key={deal.id}
              href={`${leads}?q=${encodeURIComponent(deal.name)}`}
              className={row}
            >
              <span className='truncate'>{deal.name}</span>
              <span className={cn(due === 'late' ? 'text-destructive' : 'text-primary')}>
                {due} · {eventLocal(deal.dueAt, timezone).replace('T', ' ')}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
