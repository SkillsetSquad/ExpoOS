'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/features/workspace/components/forms';
import { workspaceHome } from '@/features/workspace/model';
import { useHydrated } from '@/hooks/use-hydrated';
import { apiRequest } from '@/lib/api-client';

export function FirstOwnerForm() {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage('');
    try {
      const response = await apiRequest('/auth/first-owner', {
        method: 'POST',
        body: JSON.stringify(fields)
      });
      if (response.ok) {
        window.location.replace(workspaceHome);
        return;
      }
      const result: { error?: string } = await response.json();
      setMessage(result.error ?? 'Could not create your account. Try again.');
    } catch {
      setMessage('Could not create your account. Try again.');
    }
    setBusy(false);
  }

  return (
    <form method='post' className='space-y-4' onSubmit={submit}>
      <fieldset disabled={!hydrated || busy} className='space-y-4'>
        <Field label='Name'>
          <Input name='name' autoComplete='name' required maxLength={100} />
        </Field>
        <Field label='Email'>
          <Input name='email' type='email' autoComplete='email' required maxLength={254} />
        </Field>
        <div>
          <Field label='Password'>
            <Input
              name='password'
              type='password'
              autoComplete='new-password'
              required
              minLength={12}
              maxLength={128}
              aria-describedby='first-owner-password-hint'
            />
          </Field>
          <span
            id='first-owner-password-hint'
            className='text-muted-foreground text-xs font-normal'
          >
            Use at least 12 characters.
          </span>
        </div>
        <Field label='Organization name'>
          <Input name='organizationName' autoComplete='organization' required maxLength={100} />
        </Field>
        <Button type='submit' className='w-full'>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
      </fieldset>
      {message && (
        <p role='alert' className='text-destructive text-sm'>
          {message}
        </p>
      )}
    </form>
  );
}
