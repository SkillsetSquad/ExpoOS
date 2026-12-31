'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  dateRange,
  eventStatuses,
  isPublic,
  placeName,
  statusLabels,
  type EventDetails,
  type EventStatus
} from '../event-types';
import { eventEditPath, eventPath, newEventPath } from '../model';
import { EventLogo, StatusBadge } from './event-badges';

function matches(event: EventDetails, needle: string) {
  return [event.name, event.city, event.venue, event.managerName].some((value) =>
    value?.toLowerCase().includes(needle)
  );
}

/** The facts both layouts show, with null where there is nothing to show. */
function facts(event: EventDetails) {
  return {
    Dates: dateRange(event.startDate, event.endDate),
    Location: placeName(event.city, event.country) || null,
    Attendance: event.expectedAttendance?.toLocaleString('en-US') ?? null,
    Manager: event.managerName
  };
}

const factNames = ['Dates', 'Location', 'Attendance', 'Manager'] as const;

export function EventDirectory({
  events,
  canCreate
}: {
  events: EventDetails[];
  canCreate: boolean;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<EventStatus | ''>('');

  const needle = query.trim().toLowerCase();
  const rows = events.filter(
    (event) => (!status || event.status === status) && (!needle || matches(event, needle))
  );

  const empty = needle || status ? 'No events match your search or filter.' : 'No events yet.';

  return (
    <PageShell
      title='Events'
      actions={
        canCreate && (
          <Link href={newEventPath} className={buttonVariants({ size: 'lg' })}>
            New event
          </Link>
        )
      }
    >
      <div className='flex flex-wrap gap-3'>
        <Input
          type='search'
          aria-label='Search events'
          placeholder='Search name, city, venue, manager…'
          className='min-w-52 flex-1'
          value={query}
          onChange={(change) => setQuery(change.target.value)}
        />
        <NativeSelect
          aria-label='Filter by status'
          value={status}
          onChange={(change) => setStatus(change.target.value as EventStatus | '')}
        >
          <NativeSelectOption value=''>All statuses</NativeSelectOption>
          {eventStatuses.map((value) => (
            <NativeSelectOption key={value} value={value}>
              {statusLabels[value]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {!rows.length ? (
        <div className='space-y-3 rounded-xl border border-dashed p-8 text-center text-sm'>
          <p>{empty}</p>
          {(needle || status) && (
            <Button
              variant='outline'
              onClick={() => {
                setQuery('');
                setStatus('');
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className='bg-card hidden overflow-hidden rounded-xl border md:block'>
            <Table aria-label='Events directory'>
              <TableHeader className='bg-muted'>
                <TableRow>
                  <TableHead className='pl-4'>Event</TableHead>
                  <TableHead>Status</TableHead>
                  {factNames.map((name) => (
                    <TableHead key={name}>{name}</TableHead>
                  ))}
                  <TableHead>
                    <span className='sr-only'>Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className='pl-4'>
                      <div className='flex items-center gap-3'>
                        <EventLogo url={event.logoUrl} name={event.name} />
                        <span className='max-w-48 truncate font-medium' title={event.name}>
                          {event.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={event.status} />
                    </TableCell>
                    {factNames.map((name) => (
                      <TableCell
                        key={name}
                        className='text-muted-foreground max-w-40 truncate text-xs tabular-nums'
                        title={facts(event)[name] ?? undefined}
                      >
                        {facts(event)[name] ?? '—'}
                      </TableCell>
                    ))}
                    <TableCell>
                      <EventActions event={event} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className='space-y-3 md:hidden'>
            {rows.map((event) => (
              <li key={event.id} className='bg-card space-y-3 rounded-xl border p-4'>
                <div className='flex items-start gap-3'>
                  <EventLogo url={event.logoUrl} name={event.name} />
                  <div className='min-w-0 flex-1'>
                    <p className='truncate font-semibold'>{event.name}</p>
                    <p className='text-muted-foreground truncate font-mono text-xs'>{event.slug}</p>
                  </div>
                  <StatusBadge status={event.status} />
                </div>
                <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs'>
                  {factNames.map((name) => {
                    const value = facts(event)[name];
                    return value ? (
                      <div key={name} className='contents'>
                        <dt className='text-muted-foreground'>{name}</dt>
                        <dd className='truncate'>{value}</dd>
                      </div>
                    ) : null;
                  })}
                </dl>
                <EventActions event={event} />
              </li>
            ))}
          </ul>
        </>
      )}
    </PageShell>
  );
}

function EventActions({ event }: { event: EventDetails }) {
  const link = buttonVariants({ variant: 'ghost' });
  return (
    <div className='flex items-center gap-1 md:justify-end'>
      <Link
        href={eventPath(event.id, 'overview')}
        aria-label={'View overview for ' + event.name}
        className={link}
      >
        View
      </Link>
      <Link href={eventEditPath(event.id)} aria-label={'Edit ' + event.name} className={link}>
        Edit
      </Link>
      {isPublic(event) && (
        <a
          href={'/api/public/events/' + event.slug}
          target='_blank'
          rel='noopener noreferrer'
          aria-label={'Public API endpoint for ' + event.name}
          className={link}
        >
          API
        </a>
      )}
    </div>
  );
}
