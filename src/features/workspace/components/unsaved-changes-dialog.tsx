'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

export function UnsavedChangesDialog({
  name,
  saving,
  onSave,
  onDiscard,
  onStay
}: {
  name: string;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      // Escape must not close the dialog while the save it started is still running.
      onCancel={(cancel) => {
        cancel.preventDefault();
        if (!saving) onStay();
      }}
      aria-labelledby='unsaved-changes'
      className='bg-card text-foreground m-auto w-80 rounded-xl border p-6 backdrop:bg-black/50'
    >
      <div className='flex flex-col gap-2'>
        <p id='unsaved-changes' className='mb-1 font-medium break-words'>
          Unsaved changes in <span className='font-semibold'>{name}</span>
        </p>
        <Button disabled={saving} onClick={onSave}>
          {saving ? 'Saving…' : 'Save and continue'}
        </Button>
        <Button variant='secondary' disabled={saving} onClick={onDiscard}>
          Discard and continue
        </Button>
        <Button variant='ghost' disabled={saving} onClick={onStay}>
          Stay
        </Button>
      </div>
    </dialog>
  );
}
