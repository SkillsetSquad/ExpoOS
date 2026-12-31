'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useHydrated } from '@/hooks/use-hydrated';
import { apiRequest } from '@/lib/api-client';
import { panelClass } from './form-styles';

type ResponseData = { error?: string; delivery?: 'SENT' | 'UNCONFIRMED' };

export function useWorkspaceAction() {
  const [sending, setSending] = useState(false);
  // Stays busy until the refreshed data arrives, so a form cannot resubmit stale values.
  const [refreshing, startRefresh] = useTransition();
  const [message, setMessage] = useState('');
  const router = useRouter();
  const hydrated = useHydrated();

  async function submit(operation: string, payload: object, success: string) {
    setSending(true);
    setMessage('');
    try {
      const response = await apiRequest('/workspace/' + operation, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const result: ResponseData = await response.json();
      if (!response.ok) {
        setMessage(result.error ?? 'Could not save the change.');
        return false;
      }
      setMessage(
        result.delivery === 'UNCONFIRMED'
          ? 'Invitation saved. Email delivery could not be confirmed. Use Resend to try again.'
          : success
      );
      startRefresh(() => router.refresh());
      return true;
    } catch {
      setMessage('Could not complete the request. Try again.');
      return false;
    } finally {
      setSending(false);
    }
  }
  return { busy: sending || refreshing, hydrated, message, submit };
}

export function Field({
  label,
  error,
  hint,
  children
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className='space-y-1'>
      <label className='block space-y-1 text-sm font-medium'>
        <span>{label}</span>
        {children}
      </label>
      {hint && <p className='text-muted-foreground text-xs'>{hint}</p>}
      {error && (
        <p role='alert' data-field-error className='text-destructive text-xs'>
          {error}
        </p>
      )}
    </div>
  );
}

/** A titled panel that groups related fields. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={panelClass}>
      <h2 className='text-base font-semibold'>{title}</h2>
      {children}
    </section>
  );
}

export function FormMessage({ children }: { children: string }) {
  return children ? (
    <p role='status' className='text-muted-foreground text-sm'>
      {children}
    </p>
  ) : null;
}
