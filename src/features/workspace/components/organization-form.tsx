'use client';

import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { panelClass } from './form-styles';
import { Field, FormMessage, useWorkspaceAction } from './forms';

export function OrganizationForm({
  name,
  currency,
  timezone,
  currencies,
  timezones
}: {
  name: string;
  currency: string;
  timezone: string;
  currencies: string[];
  timezones: string[];
}) {
  const { busy, hydrated, message, submit } = useWorkspaceAction();
  const original = { name, currency, timezone };
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit(
      'organization',
      { ...Object.fromEntries(data), original },
      'Organization settings saved.'
    );
  }
  return (
    <form className={'max-w-2xl ' + panelClass} method='post' onSubmit={save}>
      <fieldset key={JSON.stringify(original)} disabled={busy || !hydrated} className='space-y-4'>
        <Field label='Organization name'>
          <Input name='name' defaultValue={name} maxLength={100} required />
        </Field>
        <div className='grid gap-4 sm:grid-cols-2'>
          <Field label='Default currency'>
            <SearchSelect
              name='currency'
              defaultValue={currency}
              searchLabel='Search currencies'
              options={currencies.map((item) => ({ value: item, label: item }))}
            />
          </Field>
          <Field label='Default timezone'>
            <SearchSelect
              name='timezone'
              defaultValue={timezone}
              searchLabel='Search timezones'
              options={timezones.map((item) => ({ value: item, label: item.replaceAll('_', ' ') }))}
            />
          </Field>
        </div>
        <Button type='submit'>Save settings</Button>
      </fieldset>
      <FormMessage>{message}</FormMessage>
    </form>
  );
}
