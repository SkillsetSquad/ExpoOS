'use client';

import { useId, useState } from 'react';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { SuggestInput } from '@/components/ui/suggest-input';
import type { Line } from '@/features/sponsorship/api';
import { Field } from '@/features/workspace/components/forms';
import { addDays } from './dates';
import { DEPARTMENTS, inactiveOwnerLabel } from './labels';

const radio = 'flex min-h-11 items-center gap-1.5 text-sm';

/** Who delivers a package line, and by when, once an agreement is confirmed. */
export function DeliveryDefaults({
  line,
  update,
  members,
  startDate
}: {
  line: Line;
  update: (patch: Partial<Line>) => void;
  members: { id: string; name: string }[];
  startDate: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [editingOffset, setEditingOffset] = useState(false);
  const group = useId();
  const useOffset = line.deadlineOffsetDays != null || (editingOffset && !line.deadline);
  const offsetDate =
    startDate && line.deadlineOffsetDays != null
      ? addDays(startDate, line.deadlineOffsetDays).toISOString().slice(0, 10)
      : null;

  return (
    <div className='w-full rounded-lg border'>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className='flex min-h-11 w-full items-center justify-between px-4 text-left text-sm font-medium'
      >
        <span className='truncate'>
          Delivery defaults · {line.department || 'Department, owner and deadline'}
        </span>
        <span aria-hidden className='text-muted-foreground ml-2'>
          {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <div className='flex flex-col gap-3 border-t px-4 pt-3 pb-4'>
          <Field label='Department'>
            <SuggestInput
              suggestions={DEPARTMENTS}
              value={line.department ?? ''}
              onValueChange={(v) => update({ department: v || null })}
            />
          </Field>
          <Field label='Owner'>
            <SearchSelect
              options={[
                { value: '', label: 'Unassigned' },
                ...members.map((m) => ({ value: m.id, label: m.name }))
              ]}
              value={line.ownerId ?? ''}
              selectedLabel={inactiveOwnerLabel(members, line.ownerId ?? '')}
              onValueChange={(v) => update({ ownerId: v || null })}
              searchLabel='Search members'
            />
          </Field>
          <fieldset>
            <legend className='text-sm'>Deadline</legend>
            <div className='flex flex-wrap items-center gap-2'>
              <label className={radio}>
                <input
                  type='radio'
                  name={group}
                  checked={!useOffset}
                  onChange={() => {
                    setEditingOffset(false);
                    update({ deadlineOffsetDays: null });
                  }}
                />
                Exact date
              </label>
              <label className={radio}>
                <input
                  type='radio'
                  name={group}
                  checked={useOffset}
                  onChange={() => {
                    setEditingOffset(true);
                    update({ deadline: null });
                  }}
                  disabled={!startDate}
                />
                Days from event start (negative for before)
              </label>
            </div>
            {!useOffset ? (
              <Field label='Due date'>
                <DatePicker
                  value={line.deadline ?? ''}
                  onValueChange={(v) => update({ deadline: v || null })}
                />
              </Field>
            ) : (
              <div className='mt-1 flex items-center gap-2'>
                <Input
                  aria-label='Days from event start (negative for before)'
                  type='number'
                  min={-3650}
                  max={3650}
                  value={line.deadlineOffsetDays ?? ''}
                  onChange={(e) => {
                    setEditingOffset(true);
                    update({ deadlineOffsetDays: e.target.value ? Number(e.target.value) : null });
                  }}
                  className='w-24'
                  placeholder='0'
                />
                <span className='text-muted-foreground text-sm'>days</span>
                {offsetDate && (
                  <span className='text-muted-foreground text-sm'>→ {offsetDate}</span>
                )}
              </div>
            )}
          </fieldset>
        </div>
      )}
    </div>
  );
}
