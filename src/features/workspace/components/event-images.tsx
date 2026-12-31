'use client';

import Image from 'next/image';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api-client';
import { imageKinds, imageTypes, maxImageBytes, type ImageKind } from '../event-types';
import { FormSection } from './forms';

export type EventImageUrls = Record<ImageKind, string | null>;

type Props = {
  /** Undefined until the event has been saved. */
  eventId: string | undefined;
  revision: number;
  images: EventImageUrls;
  busy: string | null;
  /** Runs one change to the event at a time, so two cannot use the same revision. */
  run: (task: ImageKind, work: () => Promise<boolean>) => Promise<boolean>;
  onChange: (kind: ImageKind, url: string | null, revision: number) => void;
};

export function EventImages({ eventId, revision, images, busy, run, onChange }: Props) {
  const router = useRouter();
  const [error, setError] = useState('');

  async function change(kind: ImageKind, file?: File) {
    if (!eventId) return;
    if (file && !imageTypes.includes(file.type)) return setError('Use a PNG, JPEG or WebP image.');
    if (file && file.size > maxImageBytes) return setError('Choose an image up to 5 MB.');
    await run(kind, async () => {
      setError('');
      const form = new FormData();
      if (file) form.set('file', file);
      else form.set('remove', '1');
      form.set('revision', String(revision));
      const path = '/events/' + eventId + '/' + kind;
      try {
        const response = await apiRequest(path, { method: 'POST', body: form });
        const result = await response.json();
        if (!response.ok) {
          setError(result.error ?? 'Could not update the image.');
          return false;
        }
        onChange(kind, file ? '/api' + path + '?v=' + result.revision : null, result.revision);
        router.refresh();
        return true;
      } catch {
        setError('Could not update the image. Try again.');
        return false;
      }
    });
  }

  return (
    <FormSection title='Branding'>
      {imageKinds.map((kind) => (
        <ImagePicker
          key={kind}
          kind={kind}
          url={images[kind]}
          disabled={!eventId || busy !== null}
          uploading={busy === kind}
          onPick={(file) => void change(kind, file)}
          onRemove={() => void change(kind)}
        />
      ))}
      {!eventId && (
        <p className='text-muted-foreground text-xs'>Save the event before uploading images.</p>
      )}
      {error && (
        <p role='alert' className='text-destructive text-xs'>
          {error}
        </p>
      )}
    </FormSection>
  );
}

function ImagePicker({
  kind,
  url,
  disabled,
  uploading,
  onPick,
  onRemove
}: {
  kind: ImageKind;
  url: string | null;
  disabled: boolean;
  uploading: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className='flex flex-wrap items-center gap-3'>
      {url && (
        <Image
          unoptimized
          src={url}
          alt={'Current ' + kind}
          width={600}
          height={128}
          className={
            kind === 'logo'
              ? 'bg-muted size-14 rounded-md border object-contain'
              : 'h-32 w-full rounded-md border object-cover'
          }
        />
      )}
      <Button
        type='button'
        variant='outline'
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {uploading ? 'Uploading…' : (url ? 'Replace ' : 'Upload ') + kind}
      </Button>
      {url && (
        <Button
          type='button'
          variant='ghost'
          disabled={disabled}
          aria-label={'Remove ' + kind}
          onClick={onRemove}
        >
          Remove
        </Button>
      )}
      <input
        ref={input}
        type='file'
        accept={imageTypes.join()}
        className='hidden'
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          // Lets the same file be picked again after a failure.
          event.target.value = '';
        }}
      />
    </div>
  );
}
