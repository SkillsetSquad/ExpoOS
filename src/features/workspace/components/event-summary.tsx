import Image from 'next/image';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { dateRange, placeName, type EventDetails } from '../event-types';
import { eventEditPath } from '../model';
import { EventLogo, StatusBadge } from './event-badges';
import { panelClass } from './form-styles';

/** Formats without going through Number, which would round large amounts. */
function formatAmount(value: string | null, currency: string) {
  if (!value) return '—';
  const [whole, fraction] = value.split('.');
  return currency + ' ' + BigInt(whole).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
}

export function EventSummary({ event }: { event: EventDetails }) {
  const details = [
    ['Dates', dateRange(event.startDate, event.endDate)],
    ['Location', placeName(event.venue, event.city, event.country)],
    ['Timezone', event.timezone],
    ['Currency', event.currency],
    ['Manager', event.managerName]
  ];
  const goals = [
    ['Attendees', event.expectedAttendance?.toLocaleString('en-US') ?? '—'],
    ['Revenue target', formatAmount(event.revenueTarget, event.currency)],
    ['Expense budget', formatAmount(event.expenseBudget, event.currency)]
  ];

  return (
    <section className={panelClass} aria-labelledby='event-summary'>
      <div className='flex items-start gap-3'>
        <EventLogo url={event.logoUrl} name={event.name} className='size-12' />
        <div className='min-w-0 flex-1'>
          <h2 id='event-summary' className='font-display text-xl leading-tight break-words'>
            {event.name}
          </h2>
          <p className='text-muted-foreground text-xs break-all'>/{event.slug}</p>
        </div>
        <StatusBadge status={event.status} />
      </div>

      {event.bannerUrl && (
        <Image
          unoptimized
          src={event.bannerUrl}
          alt=''
          width={1200}
          height={160}
          className='h-32 w-full rounded-lg border object-cover'
        />
      )}

      <dl className='grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-sm'>
        {details.map(([label, value]) =>
          value ? (
            <div key={label} className='contents'>
              <dt className='text-muted-foreground'>{label}</dt>
              <dd className='font-medium'>{value}</dd>
            </div>
          ) : null
        )}
      </dl>

      <dl className='grid gap-2 sm:grid-cols-3'>
        {goals.map(([label, value]) => (
          <div key={label} className='bg-muted rounded-lg p-3'>
            <dt className='text-muted-foreground text-xs'>{label}</dt>
            <dd className='mt-1 text-sm font-semibold break-all'>{value}</dd>
          </div>
        ))}
      </dl>

      <Link href={eventEditPath(event.id)} className={buttonVariants()}>
        Edit event
      </Link>
    </section>
  );
}
