'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { Icons } from '@/components/icons';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { sampleAttendees } from '../data/sample';
import { CheckInProgress } from './checkin-progress';
import { SampleNotice } from './sample-notice';

const filters = [
  { id: 'all', label: 'All' },
  { id: 'waiting', label: 'Not arrived' },
  { id: 'in', label: 'Checked in' }
];

export function CheckInView() {
  const [people, setPeople] = useState(sampleAttendees);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const setCheckedIn = (code: string, checkedInAt: string | null) =>
    setPeople((all) =>
      all.map((person) => (person.code === code ? { ...person, checkedInAt } : person))
    );

  const checkIn = (code: string, name: string) => {
    const time = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    setCheckedIn(code, time);
    toast.success(`${name} checked in`, {
      action: { label: 'Undo', onClick: () => setCheckedIn(code, null) }
    });
  };

  const needle = search.trim().toLowerCase();
  const rows = people.filter(
    (person) =>
      (filter === 'all' || (filter === 'in') === Boolean(person.checkedInAt)) &&
      [person.name, person.company, person.code].some((field) =>
        field.toLowerCase().includes(needle)
      )
  );
  const arrived = people.filter((person) => person.checkedInAt).length;

  return (
    <main className='mx-auto w-full max-w-3xl space-y-2 p-4 md:space-y-4 md:p-6'>
      <PageHeader
        compact
        title='Check-in'
        description='Find a name or ticket code, then check them in.'
      />
      <SampleNotice />
      <CheckInProgress arrived={arrived} total={people.length} />

      <div className='bg-background sticky top-0 z-10 space-y-2 py-1 md:space-y-3 md:py-2'>
        <div className='relative'>
          <Icons.search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2'
          />
          <Input
            type='search'
            aria-label='Search attendees'
            placeholder='Name, company or ticket code'
            className='border-teal h-12 border-2 pl-11 text-base pointer-coarse:h-14 md:text-base'
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <ToggleGroup
          aria-label='Show'
          variant='outline'
          value={[filter]}
          onValueChange={(value) => value[0] && setFilter(String(value[0]))}
        >
          {filters.map((item) => (
            <ToggleGroupItem
              key={item.id}
              value={item.id}
              className='data-pressed:bg-selected data-pressed:text-selected-foreground px-3 pointer-coarse:h-11'
            >
              {item.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {rows.length === 0 ? (
        <p className='rounded-xl border border-dashed p-8 text-center text-sm'>
          No one matches. Check the spelling, try the ticket code, or switch to All.
        </p>
      ) : (
        <ul className='bg-card divide-y overflow-hidden rounded-xl border'>
          {rows.map((person) => (
            <li key={person.code} className='flex items-center gap-3 p-3'>
              <div className='min-w-0 flex-1'>
                <p className='text-base font-bold break-words'>{person.name}</p>
                <p className='text-muted-foreground text-sm'>
                  {person.company} · {person.pass} ·{' '}
                  <span className='font-mono whitespace-nowrap'>{person.code}</span>
                </p>
              </div>
              <div className='flex h-10 w-32 shrink-0 items-center justify-end pointer-coarse:h-12'>
                {person.checkedInAt ? (
                  <>
                    <Button
                      variant='ghost'
                      className='mr-auto px-1.5'
                      aria-label={`Undo check-in for ${person.name}`}
                      onClick={() => setCheckedIn(person.code, null)}
                    >
                      Undo
                    </Button>
                    <span className='text-success inline-flex items-center gap-1 text-sm font-semibold tabular-nums'>
                      <Icons.circleCheck aria-hidden className='size-5' />
                      <span className='sr-only'>Checked in at</span>
                      {person.checkedInAt}
                    </span>
                  </>
                ) : (
                  <Button
                    size='lg'
                    className='w-full'
                    aria-label={`Check in ${person.name}`}
                    onClick={() => checkIn(person.code, person.name)}
                  >
                    Check in
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
