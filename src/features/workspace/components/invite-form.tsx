'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AccessFields, readAccess, type EventOption } from './access-fields';
import { panelClass } from './form-styles';
import { Field, FormMessage, useWorkspaceAction } from './forms';

export function InviteForm({
  events,
  mayGrantAdmin
}: {
  events: EventOption[];
  mayGrantAdmin: boolean;
}) {
  const { busy, hydrated, message, submit } = useWorkspaceAction();
  const [version, setVersion] = useState(0);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const payload = { email: data.get('email'), ...readAccess(data) };
    if (await submit('invite', payload, 'Invitation sent.')) {
      form.reset();
      setVersion((current) => current + 1);
    }
  }
  return (
    <form className={panelClass} method='post' onSubmit={send}>
      <h2 className='text-base font-semibold'>Invite a teammate</h2>
      <fieldset disabled={busy || !hydrated} className='space-y-4'>
        <Field label='Email address'>
          <Input name='email' type='email' maxLength={254} required />
        </Field>
        <AccessFields key={version} events={events} mayGrantAdmin={mayGrantAdmin} />
        <Button type='submit'>Send invitation</Button>
      </fieldset>
      <FormMessage>{message}</FormMessage>
    </form>
  );
}
