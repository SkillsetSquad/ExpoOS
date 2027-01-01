'use client';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import { controlClass } from '@/components/ui/picker-styles';
import { Select } from '@/components/ui/select';
import { channelOptions, type Contact } from '@/features/companies/components/types';
import { Field } from '@/features/workspace/components/forms';
import { today } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import { logInteraction } from './api';

const textareaClass = cn(controlClass, 'h-auto resize-none py-1.5 pointer-coarse:h-auto');

export function LogInteractionForm({
  companyId,
  contacts,
  contactsCursor,
  contactsLoading,
  onLoadMoreContacts,
  onDone,
  onCancel
}: {
  companyId: string;
  contacts: Contact[];
  contactsCursor?: string;
  contactsLoading: boolean;
  onLoadMoreContacts: () => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      companyId,
      channel: data.get('channel') ?? 'NOTE',
      summary: data.get('summary') ?? ''
    };
    const contactId = data.get('contactId') as string | null;
    if (contactId) body.contactId = contactId;
    // Whatever is left blank means now. With both blank, the server stamps the time.
    if (date || time) {
      const clock = time || new Date().toTimeString().slice(0, 5);
      body.occurredAt = new Date(`${date || today()}T${clock}`).toISOString();
    }
    setBusy(true);
    setError('');
    try {
      await logInteraction(body);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log interaction.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className='rounded-lg border bg-muted/30 p-3 space-y-3'>
      <h3 className='text-sm font-semibold'>Log interaction</h3>
      <div className='grid gap-2 sm:grid-cols-2'>
        <div className='space-y-1'>
          <label htmlFor={uid + '-ch'} className='block text-sm font-medium'>
            Channel
          </label>
          <Select id={uid + '-ch'} name='channel' defaultValue='NOTE' options={channelOptions} />
        </div>
        {(contacts.length > 0 || contactsCursor) && (
          <div className='space-y-1'>
            <label htmlFor={uid + '-ct'} className='block text-sm font-medium'>
              Contact
            </label>
            <Select
              id={uid + '-ct'}
              name='contactId'
              defaultValue=''
              options={[
                { value: '', label: 'Any contact' },
                ...contacts.map((c) => ({ value: c.id, label: c.name }))
              ]}
            />
            {contactsCursor && (
              <Button
                type='button'
                variant='ghost'
                disabled={contactsLoading}
                onClick={onLoadMoreContacts}
              >
                Load more contacts
              </Button>
            )}
          </div>
        )}
        <Field label='Date'>
          <DatePicker value={date} onValueChange={setDate} />
        </Field>
        <Field label='Time'>
          <Input type='time' value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <p className='text-muted-foreground sm:col-span-2 text-xs'>
          A blank date or time means now.
        </p>
        <div className='sm:col-span-2 space-y-1'>
          <label htmlFor={uid + '-sum'} className='block text-sm font-medium'>
            Summary *
          </label>
          <textarea
            id={uid + '-sum'}
            name='summary'
            required
            maxLength={4000}
            rows={3}
            className={textareaClass}
          />
        </div>
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      <div className='flex gap-2'>
        <LoadingButton type='submit' loading={busy}>
          Save
        </LoadingButton>
        <Button type='button' variant='outline' onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
