'use client';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import type { Contact } from '@/features/companies/components/types';
import { saveContact } from './api';
import { WhatsAppField } from './whatsapp-field';

export function ContactForm({
  companyId,
  contact,
  onDone,
  onCancel
}: {
  companyId: string;
  contact?: Contact;
  onDone: () => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      companyId,
      name: data.get('name') ?? '',
      title: data.get('title') ?? '',
      email: data.get('email') ?? '',
      whatsapp: data.get('whatsapp') ?? '',
      whatsappCountry: data.get('whatsappCountry') ?? ''
    };
    if (contact) {
      body.contactId = contact.id;
      body.revision = contact.revision;
    }
    setBusy(true);
    setError('');
    try {
      await saveContact(body);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className='rounded-lg border bg-muted/30 p-3 space-y-3'>
      <h3 className='text-sm font-semibold'>{contact ? 'Edit contact' : 'New contact'}</h3>
      <div className='grid grid-cols-2 gap-2'>
        <div className='col-span-2 space-y-1'>
          <label htmlFor={uid + '-name'} className='block text-sm font-medium'>
            Name *
          </label>
          <Input
            id={uid + '-name'}
            name='name'
            defaultValue={contact?.name ?? ''}
            required
            maxLength={160}
            autoFocus
          />
        </div>
        <div className='space-y-1'>
          <label htmlFor={uid + '-title'} className='block text-sm font-medium'>
            Title
          </label>
          <Input
            id={uid + '-title'}
            name='title'
            defaultValue={contact?.title ?? ''}
            maxLength={120}
          />
        </div>
        <div className='space-y-1'>
          <label htmlFor={uid + '-email'} className='block text-sm font-medium'>
            Email
          </label>
          <Input
            id={uid + '-email'}
            name='email'
            type='email'
            defaultValue={contact?.email ?? ''}
          />
        </div>
        <div className='col-span-2'>
          <WhatsAppField defaultValue={contact?.whatsapp} disabled={busy} />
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
