'use client';
import { useRef, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CompanyLogo } from '@/features/companies/components/company-logo';
import { cn } from '@/lib/utils';
import { uploadLogo } from './api';
import type { CompanyProfile } from './types';

export function LogoUpload({
  profile,
  onRevision,
  onFailed
}: {
  profile: CompanyProfile;
  onRevision: (rev: number, url: string | null) => void;
  /** Lets the page fetch the current revision, so that trying again can work. */
  onFailed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [askRemove, setAskRemove] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const r = await uploadLogo(profile.id, profile.revision, file);
      onRevision(r.revision, r.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
      onFailed();
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeLogo() {
    if (!profile.logoUrl) return;
    setBusy(true);
    setError('');
    try {
      const r = await uploadLogo(profile.id, profile.revision, null);
      onRevision(r.revision, r.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove logo.');
      onFailed();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className='space-y-1.5'>
      {askRemove && (
        <ConfirmDialog
          title='Remove logo?'
          description='The stored logo will be permanently deleted.'
          confirmLabel='Remove logo'
          onConfirm={() => {
            setAskRemove(false);
            void removeLogo();
          }}
          onCancel={() => setAskRemove(false)}
        />
      )}
      <CompanyLogo url={profile.logoUrl} size='lg' alt='Company logo' busy={busy} />
      {error && <p className='text-xs text-destructive'>{error}</p>}
      {!profile.archivedAt && (
        <div className='flex gap-1.5 flex-wrap'>
          <label
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'focus-within:border-ring focus-within:ring-ring/50 cursor-pointer focus-within:ring-3'
            )}
          >
            {profile.logoUrl ? 'Replace logo' : 'Upload logo'}
            <input
              ref={fileRef}
              type='file'
              accept='image/jpeg,image/png,image/webp'
              className='sr-only'
              onChange={handleFile}
              disabled={busy}
            />
          </label>
          {profile.logoUrl && (
            <Button
              type='button'
              variant='ghost'
              onClick={() => setAskRemove(true)}
              disabled={busy}
            >
              Remove
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
