'use client';
import dynamic from 'next/dynamic';
import { useCallback, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import type { CompanyProfile } from './types';

// Loaded on first open: the form carries the phone number and country data.
const CompanyForm = dynamic(() => import('./company-form').then((m) => m.CompanyForm), {
  loading: () => <Spinner className='mx-auto my-8' />
});

/** What closing the sheet would throw away: unsaved edits, or a save that is still running. */
export interface FormGuard {
  dirty: boolean;
  busy: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called with the saved company id when create/update succeeds. */
  onSaved: (id: string) => void;
  /** When editing, pass the existing profile. */
  editing?: CompanyProfile;
}

export function CompanyFormSheet({ open, onClose, onSaved, editing }: Props) {
  const guard = useRef<FormGuard>({ dirty: false, busy: false });
  const [discarding, setDiscarding] = useState(false);
  const track = useCallback((state: Partial<FormGuard>) => {
    Object.assign(guard.current, state);
  }, []);

  // Outside clicks, Escape, the close button and Cancel all come through here.
  function requestClose() {
    if (guard.current.busy) return;
    if (guard.current.dirty) setDiscarding(true);
    else onClose();
  }

  return (
    <Sheet open={open} onOpenChange={(next) => !next && requestClose()}>
      <SheetContent className='w-full overflow-y-auto sm:max-w-lg'>
        {/* Mounted fresh on each open so state resets automatically */}
        {open && (
          <>
            <SheetHeader>
              <SheetTitle className='text-xl font-bold'>
                {editing ? 'Edit company' : 'Add company'}
              </SheetTitle>
              <SheetDescription>
                {editing
                  ? `Updating ${editing.name}.`
                  : 'Fill in the details to create a new company record.'}
              </SheetDescription>
            </SheetHeader>
            <CompanyForm
              editing={editing}
              onStateChange={track}
              onCancel={requestClose}
              onSaved={onSaved}
            />
          </>
        )}
        {open && discarding && (
          <ConfirmDialog
            title={editing ? 'Discard your changes?' : 'Discard this company?'}
            description='What you entered will be lost.'
            confirmLabel='Discard'
            onConfirm={() => {
              setDiscarding(false);
              onClose();
            }}
            onCancel={() => setDiscarding(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
