'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { FormRenderer } from '@/features/forms/renderer';
import { compile, evaluate, type Values } from '@/features/forms/definition';
import type { PinnedForm } from '@/features/forms/pins';
import { Field } from '@/features/workspace/components/forms';
import { publicCheckout, type PublicTicket } from './api';
import { ErrorText, message } from './ui-shared';

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Reserves a place on opening, then asks who it is for. */
export function RegisterSheet({
  slug,
  ticket,
  token,
  onClose
}: {
  slug: string;
  ticket: PublicTicket;
  /** The link token or access code that unlocked a private ticket. */
  token?: string;
  onClose: () => void;
}) {
  const requestId = useRef<string>(crypto.randomUUID());
  // By this device's clock, counted from the time the server says is left.
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  /** Set once a code has been emailed to the address above. */
  const [verifying, setVerifying] = useState(false);
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  /** A confirmation may have got through without its reply, so a retry must stay possible. */
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const [forms, setForms] = useState<PinnedForm[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, Values>>({});

  const hold = useCallback(
    () =>
      publicCheckout<{ expiresIn: number }>(slug, 'hold', {
        ticketId: ticket.id,
        requestId: requestId.current,
        ...(token ? { token } : {})
      })
        .then(async ({ expiresIn }) => {
          setNow(Date.now());
          setDeadline(Date.now() + expiresIn * 1000);
          const { items } = await publicCheckout<{ items: PinnedForm[] }>(slug, 'forms', {
            requestId: requestId.current
          });
          setForms(items);
        })
        .catch((err) => setError(message(err, 'Could not reserve a place.'))),
    [slug, ticket.id, token]
  );

  useEffect(() => {
    void hold();
  }, [hold]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const left = deadline === null ? 0 : Math.max(0, Math.round((deadline - now) / 1000));
  const lapsed = deadline !== null && left === 0 && !tried;

  function again() {
    requestId.current = crypto.randomUUID();
    setForms(null);
    setAnswers({});
    setDeadline(null);
    setTried(false);
    setVerifying(false);
    setCode('');
    setError('');
    void hold();
  }

  function close() {
    if (sending) return;
    // Give the place back straight away; it would free itself later anyway.
    if (!sent && deadline !== null)
      void publicCheckout(slug, 'release', { requestId: requestId.current }).catch(() => {});
    onClose();
  }

  async function confirm(withCode?: string) {
    if (sending || deadline === null || forms === null) return;
    const responses = forms.map(({ versionId, definition }) => {
      const result = evaluate(compile(definition).ordered, answers[versionId] ?? {}, true);
      return { versionId, values: result.accepted, error: result.issues[0]?.message };
    });
    const firstError = responses.find(({ error }) => error)?.error;
    if (firstError) return setError(firstError);
    setSending(true);
    setError('');
    setResent(false);
    try {
      const { status } = await publicCheckout<{ status: 'verify' | 'sent' }>(slug, 'confirm', {
        requestId: requestId.current,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        ...(responses.length
          ? { answers: responses.map(({ versionId, values }) => ({ versionId, values })) }
          : {}),
        ...(withCode ? { code: withCode } : {})
      });
      if (status === 'sent') setSent(true);
      else {
        setResent(verifying);
        setVerifying(true);
      }
    } catch (err) {
      if (withCode) setTried(true);
      setError(message(err, 'Could not register.'));
    } finally {
      setSending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!verifying) {
      if (!firstName.trim() || !email.trim()) return setError('Enter your first name and email.');
      return void confirm();
    }
    if (!code.trim()) return setError('Enter the code from the email.');
    void confirm(code.trim());
  }

  return (
    <Sheet open onOpenChange={(open) => !open && close()}>
      <SheetContent className='overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-md'>
        <SheetHeader className='p-0'>
          <SheetTitle>Register</SheetTitle>
          <SheetDescription>{ticket.name}</SheetDescription>
        </SheetHeader>
        {sent ? (
          <div className='mt-4 space-y-4'>
            <p role='status' className='text-sm break-words'>
              Check the inbox for {email.trim()}. Your ticket code is on its way.
            </p>
            <Button onClick={onClose}>Done</Button>
          </div>
        ) : lapsed ? (
          <div className='mt-4 space-y-4'>
            <p role='alert' className='text-sm'>
              Your reservation expired.
            </p>
            <Button onClick={again}>Reserve again</Button>
            <ErrorText>{error}</ErrorText>
          </div>
        ) : deadline === null || forms === null ? (
          <div className='mt-4 space-y-4'>
            {error ? (
              <>
                <ErrorText>{error}</ErrorText>
                {/* The place is held but its questions did not load. The same request finds it. */}
                {deadline !== null && (
                  <Button
                    onClick={() => {
                      setError('');
                      void hold();
                    }}
                  >
                    Try again
                  </Button>
                )}
                <Button variant='outline' onClick={close}>
                  Close
                </Button>
              </>
            ) : (
              <p role='status' className='text-muted-foreground text-sm'>
                Reserving your place…
              </p>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className='mt-4 flex flex-col gap-4'>
            <p className='bg-muted rounded-lg px-3 py-2 text-sm'>
              Your place is reserved for{' '}
              <span role='timer' className='font-semibold tabular-nums'>
                {clock(left)}
              </span>
            </p>
            {verifying ? (
              <>
                <p role='status' className='text-sm break-words'>
                  {resent ? 'Sent again. ' : ''}Enter the code we emailed to {email.trim()}.
                </p>
                <Field label='Code'>
                  <Input
                    value={code}
                    inputMode='numeric'
                    autoComplete='one-time-code'
                    maxLength={20}
                    autoFocus
                    onChange={(e) => setCode(e.target.value)}
                  />
                </Field>
                <div className='flex flex-wrap gap-2'>
                  <Button
                    type='button'
                    variant='outline'
                    disabled={sending}
                    onClick={() => void confirm()}
                  >
                    Send again
                  </Button>
                  <Button
                    type='button'
                    variant='outline'
                    disabled={sending}
                    onClick={() => {
                      setVerifying(false);
                      setCode('');
                      setError('');
                    }}
                  >
                    Change email
                  </Button>
                </div>
              </>
            ) : (
              <>
                <Field label='First name'>
                  <Input
                    value={firstName}
                    autoComplete='given-name'
                    maxLength={160}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </Field>
                <Field label='Last name'>
                  <Input
                    value={lastName}
                    autoComplete='family-name'
                    maxLength={160}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </Field>
                <Field label='Email' hint='We send a code here to confirm it is you.'>
                  <Input
                    type='email'
                    value={email}
                    autoComplete='email'
                    maxLength={254}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                {forms.map(({ versionId, definition }) => (
                  <FormRenderer
                    key={versionId}
                    definition={definition}
                    values={answers[versionId] ?? {}}
                    onChange={(values) =>
                      setAnswers((current) => ({ ...current, [versionId]: values }))
                    }
                  />
                ))}
              </>
            )}
            <ErrorText>{error}</ErrorText>
            <div className='flex justify-end gap-2 pb-2'>
              <Button type='button' variant='outline' disabled={sending} onClick={close}>
                Cancel
              </Button>
              <Button type='submit' disabled={sending}>
                {verifying
                  ? sending
                    ? 'Registering…'
                    : 'Register'
                  : sending
                    ? 'Sending…'
                    : 'Email me a code'}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
