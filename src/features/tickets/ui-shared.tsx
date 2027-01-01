'use client';

import type { ComponentProps, ReactNode } from 'react';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { controlClass } from '@/components/ui/picker-styles';
import { Field } from '@/features/workspace/components/forms';
import { cn } from '@/lib/utils';
import { statusLabels } from './api';

export const textareaClass = cn(controlClass, 'h-auto resize-y py-1.5 pointer-coarse:h-auto');

export const controlOptions = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'OPEN', label: 'Open for sale' },
  { value: 'PAUSED', label: 'Paused' }
];

export const taxOptions = [
  { value: 'NONE', label: 'No tax' },
  { value: 'INCLUSIVE', label: 'Tax included in price' },
  { value: 'EXCLUSIVE', label: 'Tax added at checkout' }
];

export const pricingOptions = [
  { value: 'FREE', label: 'Free' },
  { value: 'PAID', label: 'Paid' }
];

const statusTone: Record<string, string> = {
  Available: 'text-success',
  Scheduled: 'text-warning',
  Paused: 'text-warning'
};

export function StatusTag({ status }: { status: string }) {
  const label = (statusLabels as Record<string, string>)[status] ?? status;
  return (
    <span className={cn('font-semibold', statusTone[label] ?? 'text-muted-foreground')}>
      {label}
    </span>
  );
}

export function Checkbox({
  label,
  hint,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode; hint?: string }) {
  return (
    <label className='flex min-h-11 items-start gap-3 text-sm'>
      <input type='checkbox' className='accent-primary mt-0.5 size-5 shrink-0' {...props} />
      <span className='flex flex-col'>
        <span className='font-medium'>{label}</span>
        {hint && <span className='text-muted-foreground text-xs'>{hint}</span>}
      </span>
    </label>
  );
}

/** Local `YYYY-MM-DDTHH:mm` made of a date picker and a time input, in the event's zone. */
export function DateTimeField({
  label,
  value,
  onChange,
  timezone,
  hint
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  timezone: string;
  hint?: string;
}) {
  const [date, time] = value ? value.split('T') : ['', ''];
  return (
    <fieldset className='space-y-1'>
      <legend className='text-sm font-medium'>{label}</legend>
      <div className='grid grid-cols-[minmax(0,1fr)_7.5rem] items-end gap-2'>
        <Field label='Date'>
          <DatePicker
            value={date}
            onValueChange={(next) => onChange(next ? `${next}T${time || '00:00'}` : '')}
          />
        </Field>
        <Field label='Time'>
          <Input
            type='time'
            disabled={!date}
            value={time ?? ''}
            onChange={(event) => onChange(date ? `${date}T${event.target.value || '00:00'}` : '')}
          />
        </Field>
      </div>
      <p className='text-muted-foreground text-xs'>{hint ?? `Event time zone: ${timezone}`}</p>
    </fieldset>
  );
}

export function ErrorText({ children }: { children?: string }) {
  return children ? (
    <p role='alert' className='text-destructive text-sm'>
      {children}
    </p>
  ) : null;
}

export function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
