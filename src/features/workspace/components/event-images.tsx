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
  /**
   * Called when eventId is absent so the parent can queue the file for atomic
   * save and hand back an object URL via images[kind].
   */
  onStage: (kind: ImageKind, file?: File) => void;
};

export function EventImages({ eventId, revision, images, busy, run, onChange, onStage }: Props) {
  const router = useRouter();
  const [error, setError] = useState('');

  function validate(file: File) {
    if (!imageTypes.includes(file.type)) {
      setError('Use a PNG, JPEG or WebP image.');
      return false;
    }
    if (file.size > maxImageBytes) {
      setError('Choose an image up to 5 MB.');
      return false;
    }
    return true;
  }

  function stage(kind: ImageKind, file?: File) {
    if (file && !validate(file)) return;
    setError('');
    onStage(kind, file);
  }

  async function upload(kind: ImageKind, file?: File) {
    if (!eventId) return;
    if (file && !validate(file)) return;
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
          disabled={busy !== null}
          uploading={busy === kind}
          staged={!eventId}
          onPick={(file) => (eventId ? void upload(kind, file) : stage(kind, file))}
          onRemove={() => (eventId ? void upload(kind) : stage(kind))}
        />
      ))}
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
  staged,
  onPick,
  onRemove
}: {
  kind: ImageKind;
  url: string | null;
  disabled: boolean;
  uploading: boolean;
  /** True when the file is queued but not yet persisted. */
  staged: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const uploadLabel = uploading ? 'Uploading…' : (url ? 'Replace ' : 'Upload ') + kind;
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
        {uploadLabel}
      </Button>
      {url && (
        <Button
          type='button'
          variant='ghost'
          disabled={disabled}
          // The name starts with the visible word, so voice control can find the button.
          aria-label={(staged ? 'Clear ' : 'Remove ') + kind}
          onClick={onRemove}
        >
          {staged ? 'Clear' : 'Remove'}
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
          event.target.value = '';
        }}
      />
    </div>
  );
}
