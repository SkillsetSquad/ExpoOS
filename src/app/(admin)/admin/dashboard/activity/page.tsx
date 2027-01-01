import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { describeDetails } from '@/features/workspace/audit-details';
import { panelClass } from '@/features/workspace/components/form-styles';
import { auditLabels, dashboard, type AuditAction } from '@/features/workspace/model';
import { auditPage } from '@/features/workspace/data';
import { getPrisma } from '@/server/db/prisma';

export const metadata = { title: 'Activity' };
const activityPath = dashboard + '/activity';

export default async function ActivityPage({
  searchParams
}: {
  searchParams: Promise<{ action?: string; event?: string; after?: string }>;
}) {
  const access = await requireWorkspaceManager();
  const input = await searchParams;
  const action =
    typeof input.action === 'string' && Object.hasOwn(auditLabels, input.action)
      ? input.action
      : undefined;
  const eventId = access.events.find((event) => event.id === input.event)?.id;
  const { rows, hasPrevious, nextCursor } = await auditPage(getPrisma(), {
    action,
    eventId,
    after: input.after
  });
  const { timezone } = access.member.organization;
  const date = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone
  });
  const events = new Map(access.events.map((event) => [event.id, event.name]));
  const filters = new URLSearchParams();
  if (action) filters.set('action', action);
  if (eventId) filters.set('event', eventId);
  if (nextCursor) filters.set('after', nextCursor);

  return (
    <PageShell title='Activity' description={'Times shown in ' + timezone.replaceAll('_', ' ')}>
      {/* Keyed so that Clear, which only changes the URL, also resets the pickers. */}
      <form
        key={(action ?? '') + '|' + (eventId ?? '')}
        className='flex flex-wrap items-end gap-3'
        action={activityPath}
      >
        <div className='space-y-1 text-sm'>
          <label htmlFor='activity-action' className='block'>
            Action
          </label>
          <Select
            id='activity-action'
            name='action'
            className='min-w-52'
            defaultValue={action ?? ''}
            options={[
              { value: '', label: 'All actions' },
              ...Object.entries(auditLabels).map(([value, label]) => ({ value, label }))
            ]}
          />
        </div>
        <div className='space-y-1 text-sm'>
          <label htmlFor='activity-event' className='block'>
            Event
          </label>
          <Select
            id='activity-event'
            name='event'
            className='min-w-52'
            defaultValue={eventId ?? ''}
            options={[
              { value: '', label: 'All events' },
              ...access.events.map((event) => ({ value: event.id, label: event.name }))
            ]}
          />
        </div>
        <Button type='submit' variant='outline'>
          Apply filters
        </Button>
        {(action || eventId || hasPrevious) && (
          <Button variant='ghost' render={<Link aria-label='Clear' href={activityPath} />}>
            Clear
          </Button>
        )}
      </form>
      <section className={panelClass} aria-label='Audit entries'>
        {rows.length === 0 && (
          <p className='text-muted-foreground text-sm'>No matching activity.</p>
        )}
        {rows.length > 0 && (
          <ul className='divide-y'>
            {rows.map((row) => (
              <li key={row.id} className='space-y-1 py-3 text-sm'>
                <div className='flex flex-wrap items-start justify-between gap-1'>
                  <p className='font-medium'>
                    {auditLabels[row.action as AuditAction] ?? row.action}
                  </p>
                  <time dateTime={row.createdAt.toISOString()} className='text-muted-foreground'>
                    {date.format(row.createdAt)}
                  </time>
                </div>
                <p className='text-muted-foreground break-words'>
                  {[row.actorName, row.targetLabel, row.eventId && events.get(row.eventId)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {row.details && (
                  <details className='text-muted-foreground break-words'>
                    <summary className='w-fit cursor-pointer'>Details</summary>
                    <p className='mt-1'>{describeDetails(row.details, events)}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {nextCursor && (
        <Button
          variant='outline'
          render={<Link aria-label='Older activity' href={activityPath + '?' + filters} />}
        >
          Older activity
        </Button>
      )}
    </PageShell>
  );
}
