'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { dateRange, placeName } from '../event-types';
import { dashboard, eventPath, managesWorkspace, newEventPath } from '../model';
import type { WorkspaceEvent } from '../model';
import { EventLogo, StatusBadge } from './event-badges';
import { useWorkspaceNavigation } from './navigation';

export function EventSwitcher() {
  const { role, events, eventId, navigate } = useWorkspaceNavigation();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);

  const current = events.find((event) => event.id === eventId);
  const needle = query.trim().toLowerCase();
  const shown = events.filter((event) =>
    [event.name, event.city].some((value) => value?.toLowerCase().includes(needle))
  );
  const canCreate = managesWorkspace(role);
  const canManage = canCreate || events.some((event) => event.canManage);

  function visit(path: string) {
    setOpen(false);
    setQuery('');
    navigate(path);
  }

  function switchTo(event: WorkspaceEvent) {
    const segment = pathname.split('/').at(-1);
    if (segment === 'sponsors' && event.areas.includes('companies')) {
      visit(eventPath(event.id) + '/sponsors');
      return;
    }
    visit(eventPath(event.id, event.areas.find((area) => area === segment) ?? event.areas[0]));
  }

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    function close(outside: PointerEvent | FocusEvent) {
      if (!container.current?.contains(outside.target as Node)) setOpen(false);
    }
    function escape(press: KeyboardEvent) {
      if (press.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!events.length && !canCreate) return null;

  return (
    <div ref={container} className='relative'>
      <button
        type='button'
        ref={trigger}
        onClick={() => setOpen((value) => !value)}
        className='bg-muted hover:bg-card flex h-11 max-w-[min(180px,calc(100vw-5rem))] items-center gap-2 overflow-hidden rounded-lg border px-2 sm:w-56 sm:max-w-none lg:w-72'
        aria-label='Switch event'
        aria-haspopup='true'
        aria-expanded={open}
      >
        <EventLogo url={current?.logoUrl} name={current?.name ?? '?'} className='size-6' />
        <span className='flex-1 truncate text-left text-sm'>{current?.name ?? 'Select event'}</span>
        {current && <StatusBadge status={current.status} className='hidden sm:inline-flex' />}
        <Icons.chevronsUpDown aria-hidden className='text-muted-foreground size-4 shrink-0' />
      </button>

      {open && (
        <div className='bg-card absolute top-13 right-0 z-40 flex max-h-96 w-72 flex-col rounded-lg border shadow-lg max-sm:fixed max-sm:inset-x-4 max-sm:top-14 max-sm:w-auto'>
          <div className='border-b p-2'>
            <Input
              ref={search}
              aria-label='Search events'
              placeholder='Search events…'
              value={query}
              onChange={(change) => setQuery(change.target.value)}
            />
          </div>
          <ul className='flex-1 overflow-y-auto'>
            {shown.map((event) => (
              <li key={event.id}>
                <button
                  type='button'
                  onClick={() => switchTo(event)}
                  className={cn(
                    'hover:bg-muted flex w-full items-center gap-2 px-3 py-2 text-left',
                    event.id === eventId && 'bg-muted'
                  )}
                >
                  <EventLogo url={event.logoUrl} name={event.name} className='size-7' />
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate text-sm'>{event.name}</span>
                    <span className='text-muted-foreground block truncate text-xs'>
                      {[placeName(event.city), dateRange(event.startDate, null)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <StatusBadge status={event.status} />
                </button>
              </li>
            ))}
          </ul>
          {canManage && (
            <div className='flex flex-col gap-1 border-t p-2'>
              <Button
                variant='ghost'
                className='text-primary justify-start'
                onClick={() => visit(dashboard + '/events')}
              >
                Manage events
              </Button>
              {canCreate && (
                <Button
                  variant='ghost'
                  className='text-primary justify-start'
                  onClick={() => visit(newEventPath)}
                >
                  New event
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
