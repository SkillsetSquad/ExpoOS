'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient, ApiError } from '@/lib/api-client';
import { requestForFile } from './board-state';

type Props = {
  eventId: string;
  item: { id: string; revision: number; attachments: { id: string; name: string }[] };
  canUpload: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onRefresh: () => Promise<void>;
};

export function EvidenceFiles({ eventId, item, canUpload, busy, setBusy, onRefresh }: Props) {
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const endpoint = '/events/' + eventId + '/deliverables';

  async function upload(file: File) {
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      setError('Choose a file up to 5 MB.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const fingerprint =
        file.name +
        ':' +
        Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      // The same file keeps its request ID, so a retry cannot attach it twice.
      requestRef.current = requestForFile(requestRef.current, fingerprint, () =>
        crypto.randomUUID()
      );
      const body = new FormData();
      body.append('action', 'upload');
      body.append('id', item.id);
      body.append('revision', String(item.revision));
      body.append('requestId', requestRef.current.id);
      body.append('file', file);
      await apiClient(endpoint, { method: 'POST', body });
      requestRef.current = null;
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
      if (e instanceof ApiError && e.status === 409) await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {item.attachments.map((file) => (
        <a
          key={file.id}
          href={'/api' + endpoint + '?file=' + file.id}
          className='text-primary block text-sm underline'
        >
          {file.name}
        </a>
      ))}
      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      )}
      {canUpload && (
        <>
          <input
            accept='.pdf,.png,.jpg,.jpeg'
            ref={fileRef}
            type='file'
            className='sr-only'
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = '';
            }}
          />
          <Button disabled={busy} onClick={() => fileRef.current?.click()}>
            Upload file
          </Button>
        </>
      )}
    </>
  );
}
