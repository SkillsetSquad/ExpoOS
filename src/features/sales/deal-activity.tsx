'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { sales, type Deal, type Details } from './api';
import { eventLocal } from './values';

const channels = [
  { value: 'NOTE', label: 'Note' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'CALL', label: 'Call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'MEETING', label: 'Meeting' },
  { value: 'OTHER', label: 'Other' }
];

/** A deal's history, notes and files. Loaded when the tab is opened. */
export function DealActivity({
  eventId,
  deal,
  timezone,
  onError
}: {
  eventId: string;
  deal: Deal;
  timezone: string;
  onError: (message: string | null) => void;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [busy, setBusy] = useState(false);
  // The channel picker ignores form.reset(), so a saved note gets a new one.
  const [notesSaved, setNotesSaved] = useState(0);
  const noteRequest = useRef<{ key: string; id: string } | null>(null);
  const fileRequest = useRef<{ key: string; id: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      sales<Details>(eventId, 'details?id=' + deal.id)
        .then(setDetails)
        .catch(() => onError('Unable to load activity.')),
    [eventId, deal.id, onError]
  );
  useEffect(() => {
    void load();
  }, [load]);

  /** A retry of the same content reuses its ID, so the server stores it once. */
  function requestId(ref: typeof noteRequest, key: string) {
    if (ref.current?.key !== key) ref.current = { key, id: crypto.randomUUID() };
    return ref.current.id;
  }

  async function send(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      await action();
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Unable to save.');
    } finally {
      setBusy(false);
    }
  }

  function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const channel = String(data.get('channel'));
    const summary = String(data.get('summary')).trim();
    if (!summary) return;
    void send(async () => {
      await sales(eventId, 'note', {
        id: deal.id,
        requestId: requestId(noteRequest, JSON.stringify([channel, summary])),
        channel,
        summary
      });
      noteRequest.current = null;
      form.reset();
      setNotesSaved((count) => count + 1);
    });
  }

  function upload(file: File) {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg'].includes(file.type);
    if (!allowed || file.size > 5 * 1024 * 1024)
      return onError('Attach a PDF, PNG or JPEG up to 5MB.');
    void send(async () => {
      const body = new FormData();
      body.set('id', deal.id);
      body.set(
        'requestId',
        requestId(fileRequest, JSON.stringify([file.name, file.size, file.lastModified]))
      );
      body.set('file', file);
      await sales(eventId, 'upload', body);
      fileRequest.current = null;
    });
  }

  return (
    <div className='flex flex-col gap-4 p-4'>
      <form onSubmit={addNote} className='flex flex-col gap-2 rounded-xl border p-3'>
        <Select
          key={notesSaved}
          options={channels}
          name='channel'
          defaultValue='NOTE'
          aria-label='Channel'
        />
        <textarea
          name='summary'
          rows={3}
          aria-label='Interaction summary'
          className='w-full rounded-xl border bg-card p-2 text-sm'
          placeholder='Log an interaction…'
        />
        <Button type='submit' className='h-11' disabled={busy}>
          Add
        </Button>
      </form>

      <Button
        type='button'
        variant='outline'
        disabled={busy}
        onClick={() => fileInput.current?.click()}
      >
        Attach PDF / PNG / JPEG
      </Button>
      <input
        ref={fileInput}
        type='file'
        accept='application/pdf,image/png,image/jpeg'
        className='hidden'
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) upload(file);
        }}
      />

      {!details && <p className='text-sm text-muted-foreground'>Loading activity…</p>}
      {details?.attachments.length ? (
        <ul className='flex flex-col gap-1'>
          {details.attachments.map((a) => (
            <li key={a.id}>
              <a
                className='flex min-h-11 items-center text-sm text-primary underline'
                href={`/api/events/${eventId}/sales/download?id=${a.id}`}
              >
                {a.name}
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className='flex flex-col gap-3'>
        {(details?.activity ?? []).map((a) => (
          <li key={a.id} className='rounded-xl border p-3'>
            <div className='flex justify-between text-xs text-muted-foreground'>
              <span>{a.author}</span>
              <span>{eventLocal(a.at, timezone).replace('T', ' ')}</span>
            </div>
            <p className='mt-1 text-sm text-primary'>{a.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
