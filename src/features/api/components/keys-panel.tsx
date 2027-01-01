'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import { Select } from '@/components/ui/select';
import { panelClass } from '@/features/workspace/components/form-styles';
import { Field } from '@/features/workspace/components/forms';
import { useHydrated } from '@/hooks/use-hydrated';
import { apiClient } from '@/lib/api-client';
import { resourceIds, resources, type Resource } from '../scopes';
import { CopyButton } from './code-block';

export type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  events: string;
  permissions: string;
  created: string;
  lastUsed: string | null;
  revoked: string | null;
};

type Level = '' | 'read' | 'write';
const noAccess = Object.fromEntries(resourceIds.map((id) => [id, ''])) as Record<Resource, Level>;

const post = <T,>(operation: string, body: object) =>
  apiClient<T>('/workspace/' + operation, { method: 'POST', body: JSON.stringify(body) });

function CreateKey({ events }: { events: { id: string; name: string }[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [name, setName] = useState('');
  const [reach, setReach] = useState('all');
  const [eventIds, setEventIds] = useState<string[]>([]);
  const [levels, setLevels] = useState(noAccess);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [secret, setSecret] = useState('');
  const allEvents = reach === 'all';
  const available = resourceIds.filter((id) => allEvents || !resources[id].allEventsOnly);
  const scopes = available.flatMap((id) => (levels[id] ? [id + ':' + levels[id]] : []));
  const setAll = (level: Level) =>
    setLevels(
      Object.fromEntries(
        resourceIds.map((id) => [id, level === 'write' && !resources[id].write ? 'read' : level])
      ) as Record<Resource, Level>
    );

  async function create(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!scopes.length) return setError('Give the key at least one permission.');
    if (!allEvents && !eventIds.length) return setError('Choose at least one event.');
    setBusy(true);
    try {
      const { key } = await post<{ key: string }>('create-api-key', {
        name,
        allEvents,
        eventIds: allEvents ? [] : eventIds,
        scopes
      });
      setSecret(key);
      setName('');
      setReach('all');
      setEventIds([]);
      setLevels(noAccess);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the key.');
      // It may exist even though the reply was lost. Show the list so it can be revoked.
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (secret)
    return (
      <section className={panelClass} aria-label='Your new key'>
        <h2 className='text-base font-semibold'>Copy your new key now</h2>
        <p className='text-muted-foreground text-sm'>
          It is shown only once. Store it in your server’s secrets, never in a web page or app.
        </p>
        <code className='bg-muted block rounded-md p-3 text-sm break-all'>{secret}</code>
        <div className='flex flex-wrap gap-2'>
          <CopyButton text={secret} label='Copy key' />
          <Button type='button' variant='ghost' onClick={() => setSecret('')}>
            Done
          </Button>
        </div>
      </section>
    );

  return (
    <form className={panelClass} method='post' onSubmit={create}>
      <h2 className='text-base font-semibold'>Create a key</h2>
      <fieldset disabled={busy || !hydrated} className='space-y-4'>
        <div className='grid gap-4 sm:grid-cols-2'>
          <Field label='Name' hint='What will use it, such as “Website registrations”.'>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              required
            />
          </Field>
          <div className='space-y-1 text-sm font-medium'>
            <label htmlFor='key-events' className='block'>
              Events
            </label>
            <Select
              id='key-events'
              className='w-full'
              value={reach}
              onValueChange={setReach}
              options={[
                { value: 'all', label: 'All events' },
                { value: 'some', label: 'Only selected events' }
              ]}
            />
          </div>
        </div>
        {!allEvents && (
          <fieldset className='space-y-2'>
            <legend className='text-sm font-medium'>Selected events</legend>
            {!events.length && (
              <p className='text-muted-foreground text-sm'>Create an event first.</p>
            )}
            <div className='grid gap-2 sm:grid-cols-2'>
              {events.map((event) => (
                <label
                  key={event.id}
                  className='flex min-h-11 items-center gap-2 rounded-md border px-3 py-2 text-sm'
                >
                  <input
                    type='checkbox'
                    checked={eventIds.includes(event.id)}
                    onChange={(change) =>
                      setEventIds((ids) =>
                        change.target.checked
                          ? [...ids, event.id]
                          : ids.filter((id) => id !== event.id)
                      )
                    }
                  />
                  <span className='break-words'>{event.name}</span>
                </label>
              ))}
            </div>
            <p className='text-muted-foreground text-xs'>
              A limited key cannot reach the shared company and attendee directories, the team or
              the activity log. It works through its events’ own endpoints.
            </p>
          </fieldset>
        )}
        <fieldset className='space-y-2'>
          <legend className='text-sm font-medium'>Permissions</legend>
          <div className='flex flex-wrap gap-2'>
            <Button type='button' variant='outline' onClick={() => setAll('read')}>
              Read everything
            </Button>
            <Button type='button' variant='outline' onClick={() => setAll('write')}>
              Full access
            </Button>
            <Button type='button' variant='ghost' onClick={() => setAll('')}>
              Clear
            </Button>
          </div>
          <ul className='grid gap-2 sm:grid-cols-2 xl:grid-cols-3'>
            {available.map((id) => (
              <li
                key={id}
                className='flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm'
              >
                <span>{resources[id].label}</span>
                <Select
                  aria-label={resources[id].label + ' access'}
                  className='w-40'
                  value={levels[id]}
                  onValueChange={(level) =>
                    setLevels((current) => ({ ...current, [id]: level as Level }))
                  }
                  options={[
                    { value: '', label: 'No access' },
                    { value: 'read', label: 'Read' },
                    ...(resources[id].write ? [{ value: 'write', label: 'Read and write' }] : [])
                  ]}
                />
              </li>
            ))}
          </ul>
        </fieldset>
        <LoadingButton type='submit' loading={busy}>
          Create key
        </LoadingButton>
      </fieldset>
      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      )}
    </form>
  );
}

export function KeysPanel({
  events,
  keys
}: {
  events: { id: string; name: string }[];
  keys: KeyRow[];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [revoking, setRevoking] = useState<KeyRow | null>(null);
  const [error, setError] = useState('');

  async function revoke(key: KeyRow) {
    setRevoking(null);
    setError('');
    try {
      await post('revoke-api-key', { id: key.id });
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not revoke the key.');
    }
  }

  return (
    <div className='space-y-4'>
      <CreateKey events={events} />
      <section className={panelClass} aria-label='API keys'>
        <h2 className='text-base font-semibold'>Keys</h2>
        {error && (
          <p role='alert' className='text-destructive text-sm'>
            {error}
          </p>
        )}
        {!keys.length && (
          <p className='text-muted-foreground rounded-xl border border-dashed p-4 text-sm'>
            No keys yet. Create one for each system you connect, so you can revoke it on its own.
          </p>
        )}
        <ul className='divide-y'>
          {keys.map((key) => (
            <li key={key.id} className='flex flex-wrap items-start justify-between gap-3 py-3'>
              <div className='min-w-0 space-y-1 text-sm'>
                <p className='font-semibold break-words'>
                  {key.name}{' '}
                  <code className='text-muted-foreground font-normal'>{key.prefix}…</code>
                </p>
                <p className='break-words'>{key.events}</p>
                <p className='text-muted-foreground break-words'>{key.permissions}</p>
                <p className='text-muted-foreground text-xs'>
                  Created {key.created} ·{' '}
                  {key.lastUsed ? 'Last used ' + key.lastUsed : 'Not used yet'}
                </p>
              </div>
              {key.revoked ? (
                <span className='text-muted-foreground text-sm'>Revoked {key.revoked}</span>
              ) : (
                <Button
                  type='button'
                  variant='outline'
                  disabled={!hydrated}
                  onClick={() => setRevoking(key)}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {revoking && (
        <ConfirmDialog
          title={'Revoke ' + revoking.name + '?'}
          description='Anything using this key stops working at once. This cannot be undone.'
          confirmLabel='Revoke key'
          onConfirm={() => void revoke(revoking)}
          onCancel={() => setRevoking(null)}
        />
      )}
    </div>
  );
}
