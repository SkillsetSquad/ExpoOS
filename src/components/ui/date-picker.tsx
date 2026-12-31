'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Popover } from '@base-ui/react/popover';
import { IconCalendar, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { popupClass, triggerClass } from '@/components/ui/picker-styles';
import { Select } from '@/components/ui/select';
import {
  addDays,
  addMonths,
  clampDate,
  formatDate,
  monthWeeks,
  parseDate,
  today,
  weekday
} from '@/lib/calendar';
import { cn } from '@/lib/utils';

type Props = {
  /** `YYYY-MM-DD`, or empty for no date. */
  value: string;
  onValueChange: (value: string) => void;
  /** Days outside these bounds cannot be picked. */
  min?: string;
  max?: string;
  /** Both ends of a span to shade, such as the days of an event. */
  rangeStart?: string;
  rangeEnd?: string;
  disabled?: boolean;
};

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const months = Array.from({ length: 12 }, (_, month) => ({
  value: String(month),
  label: formatDate(`2026-${String(month + 1).padStart(2, '0')}-01`, { month: 'long' })
}));

const keySteps: Record<string, (iso: string, shift: boolean) => string> = {
  ArrowLeft: (iso) => addDays(iso, -1),
  ArrowRight: (iso) => addDays(iso, 1),
  ArrowUp: (iso) => addDays(iso, -7),
  ArrowDown: (iso) => addDays(iso, 7),
  Home: (iso) => addDays(iso, -weekday(iso)),
  End: (iso) => addDays(iso, 6 - weekday(iso)),
  PageUp: (iso, shift) => addMonths(iso, shift ? -12 : -1),
  PageDown: (iso, shift) => addMonths(iso, shift ? 12 : 1)
};

function DatePicker({ value, onValueChange, min, max, rangeStart, rangeEnd, disabled }: Props) {
  const valueId = useId();
  const selected = parseDate(value) ? value : '';
  const [open, setOpen] = useState(false);
  // The day that has keyboard focus, which also decides the month on show.
  const [cursor, setCursor] = useState('');
  const cursorDay = useRef<HTMLButtonElement>(null);

  function changeOpen(next: boolean) {
    if (next) setCursor(selected || clampDate(today(), min, max));
    setOpen(next);
  }

  function pick(next: string) {
    onValueChange(next);
    setOpen(false);
  }

  function step(event: KeyboardEvent<HTMLButtonElement>) {
    const move = keySteps[event.key];
    if (!move) return;
    event.preventDefault();
    // Render first, so the day being moved to exists before it takes focus.
    flushSync(() => setCursor(move(cursor, event.shiftKey)));
    cursorDay.current?.focus();
  }

  const now = today();
  const shown = parseDate(cursor) ?? parseDate(now)!;
  const firstYear = Math.min(parseDate(now)!.year - 10, shown.year);
  const lastYear = Math.max(parseDate(now)!.year + 20, shown.year);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => ({
    value: String(firstYear + index),
    label: String(firstYear + index)
  }));
  const spanned = (day: string) =>
    !!rangeStart && !!rangeEnd && day >= rangeStart && day <= rangeEnd;
  const blocked = (day: string) => clampDate(day, min, max) !== day;

  return (
    // One box in the parent's eyes, so its spacing skips the hidden elements beside the trigger.
    <div className='contents'>
      <Popover.Root open={open} onOpenChange={changeOpen}>
        <Popover.Trigger
          data-slot='date-picker'
          disabled={disabled}
          aria-describedby={valueId}
          className={triggerClass}
        >
          <span
            id={valueId}
            className={cn('truncate tabular-nums', !selected && 'text-muted-foreground')}
          >
            {selected
              ? formatDate(selected, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric'
                })
              : 'Select date'}
          </span>
          <IconCalendar className='text-muted-foreground size-4 shrink-0' aria-hidden />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            className='isolate z-50 outline-none'
            sideOffset={4}
            align='start'
            // A short screen has no room above or below, so the calendar slides over its field.
            collisionAvoidance={{ side: 'shift', align: 'shift' }}
          >
            <Popover.Popup
              initialFocus={cursorDay}
              aria-label='Choose a date'
              className={cn(
                popupClass,
                'max-h-(--available-height) w-[min(19rem,calc(100vw-1rem))] space-y-2 overflow-y-auto p-2'
              )}
            >
              {/* Narrow arrows leave room for "September" on a 320px screen. */}
              <div className='flex items-center gap-1'>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon'
                  className='pointer-coarse:w-9'
                  aria-label='Previous month'
                  onClick={() => setCursor(addMonths(cursor, -1))}
                >
                  <IconChevronLeft aria-hidden />
                </Button>
                <Select
                  aria-label='Month'
                  className='flex-1 gap-1 px-2 font-semibold'
                  options={months}
                  value={String(shown.month)}
                  onValueChange={(month) =>
                    setCursor(addMonths(cursor, Number(month) - shown.month))
                  }
                />
                <Select
                  aria-label='Year'
                  className='w-21 shrink-0 gap-1 px-2 font-semibold tabular-nums'
                  options={years}
                  value={String(shown.year)}
                  onValueChange={(year) =>
                    setCursor(addMonths(cursor, (Number(year) - shown.year) * 12))
                  }
                />
                <Button
                  type='button'
                  variant='ghost'
                  size='icon'
                  className='pointer-coarse:w-9'
                  aria-label='Next month'
                  onClick={() => setCursor(addMonths(cursor, 1))}
                >
                  <IconChevronRight aria-hidden />
                </Button>
              </div>
              <table className='w-full table-fixed border-collapse'>
                <caption className='sr-only' aria-live='polite'>
                  {months[shown.month].label} {shown.year}
                </caption>
                <thead>
                  <tr>
                    {weekdays.map((name) => (
                      <th
                        key={name}
                        abbr={name}
                        scope='col'
                        className='text-muted-foreground h-7 text-xs font-semibold'
                      >
                        {name.slice(0, 2)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthWeeks(shown.year, shown.month).map((week) => (
                    <tr key={week[0]}>
                      {week.map((day) => (
                        <td
                          key={day}
                          className={cn(
                            'p-0 py-px',
                            spanned(day) && 'bg-secondary',
                            spanned(day) && day === rangeStart && 'rounded-l-md',
                            spanned(day) && day === rangeEnd && 'rounded-r-md'
                          )}
                        >
                          <button
                            ref={day === cursor ? cursorDay : undefined}
                            type='button'
                            tabIndex={day === cursor ? 0 : -1}
                            aria-label={formatDate(day, { dateStyle: 'full' })}
                            aria-current={day === now ? 'date' : undefined}
                            aria-pressed={day === selected}
                            aria-disabled={blocked(day) || undefined}
                            onKeyDown={step}
                            onClick={() => {
                              if (!blocked(day)) pick(day);
                            }}
                            className={cn(
                              'focus-visible:ring-ring hover:bg-muted flex h-9 w-full items-center justify-center rounded-md tabular-nums outline-none focus-visible:ring-3 pointer-coarse:h-11',
                              parseDate(day)!.month !== shown.month && 'text-muted-foreground',
                              day === now && 'bg-yellow text-ink hover:bg-yellow font-bold',
                              day === selected &&
                                'bg-selected text-selected-foreground hover:bg-selected font-bold',
                              blocked(day) &&
                                'cursor-not-allowed line-through opacity-40 hover:bg-transparent'
                            )}
                          >
                            {parseDate(day)!.day}
                          </button>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className='flex justify-between gap-2 border-t pt-2'>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={blocked(now)}
                  onClick={() => pick(now)}
                >
                  Today
                </Button>
                <Button type='button' variant='ghost' disabled={!selected} onClick={() => pick('')}>
                  Clear date
                </Button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export { DatePicker };
