'use client';

import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FormMessage, useWorkspaceAction } from './forms';

type EventData = {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  timezone: string;
};

export function EventForm({
  event,
  defaults
}: {
  event?: EventData;
  defaults: { currency: string; timezone: string };
}) {
  const { busy, hydrated, message, submit } = useWorkspaceAction();
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const saved = await submit(
      event ? 'edit-event' : 'create-event',
      {
        id: event?.id,
        original: event && { name: event.name, startDate: event.startDate, endDate: event.endDate },
        name: data.get('name'),
        startDate: data.get('startDate') || null,
        endDate: data.get('endDate') || null
      },
      event ? 'Event saved.' : 'Event created.'
    );
    if (saved && !event) form.reset();
  }
  const { currency, timezone } = event ?? defaults;
  return (
    <form className='space-y-3' method='post' onSubmit={save}>
      {/* Saved values remount the inputs only, so the confirmation message survives. */}
      <fieldset
        key={[event?.name, event?.startDate, event?.endDate].join('|')}
        disabled={busy || !hydrated}
        className='space-y-3'
      >
        <Field label='Event name'>
          <Input name='name' defaultValue={event?.name} maxLength={100} required />
        </Field>
        <div className='grid gap-3 sm:grid-cols-2'>
          <Field label='Start date'>
            <Input name='startDate' type='date' defaultValue={event?.startDate ?? ''} />
          </Field>
          <Field label='End date'>
            <Input name='endDate' type='date' defaultValue={event?.endDate ?? ''} />
          </Field>
        </div>
        <div className='text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm'>
          <span>
            Currency <strong>{currency}</strong>
          </span>
          <span>
            Timezone <strong>{timezone.replaceAll('_', ' ')}</strong>
          </span>
        </div>
        <Button type='submit' variant={event ? 'outline' : 'default'}>
          {event ? 'Save event' : 'Create event'}
        </Button>
      </fieldset>
      <FormMessage>{message}</FormMessage>
    </form>
  );
}
