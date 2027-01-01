'use client';

import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

import { Button } from '@/components/ui/button';

type Props = {
  title: string;
  description?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmDisabled?: boolean;
  /** Extra fields. A picker inside must portal into `dialog` to appear above it. */
  children?: (dialog: RefObject<HTMLDialogElement | null>) => ReactNode;
};

/** Asks before an action that changes or hides a record. Mount it only while asking. */
function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  confirmDisabled,
  children
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // A layout effect closes the dialog while it is still on the page, which hands focus back.
  useLayoutEffect(() => {
    const element = dialog.current!;
    const stopEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.stopPropagation();
    };
    element.addEventListener('keydown', stopEscape);
    element.showModal();
    return () => {
      element.removeEventListener('keydown', stopEscape);
      element.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={(cancel) => {
        cancel.preventDefault();
        onCancel();
      }}
      aria-labelledby={titleId}
      className='bg-card text-foreground m-auto w-80 rounded-xl border p-6 backdrop:bg-black/50'
    >
      <p id={titleId} className='font-semibold break-words'>
        {title}
      </p>
      {description && <p className='text-muted-foreground mt-1 text-sm'>{description}</p>}
      {children && <div className='mt-4'>{children(dialog)}</div>}
      <div className='mt-4 flex flex-col gap-2'>
        <Button disabled={confirmDisabled} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button variant='ghost' onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </dialog>
  );
}

export { ConfirmDialog };
