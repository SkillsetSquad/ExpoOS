'use client';

import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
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
            <NativeSelect name='currency' defaultValue={currency} className='w-full'>
              {currencies.map((item) => (
                <NativeSelectOption key={item}>{item}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field label='Default timezone'>
            <NativeSelect name='timezone' defaultValue={timezone} className='w-full'>
              {timezones.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {item.replaceAll('_', ' ')}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Button type='submit'>Save settings</Button>
      </fieldset>
      <FormMessage>{message}</FormMessage>
    </form>
  );
}
