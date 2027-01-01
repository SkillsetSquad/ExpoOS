'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { SearchSelect } from '@/components/ui/search-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { Field } from '@/features/workspace/components/forms';
import { ticketRequest, type TicketRow } from './api';
import { useAttendeeSearch, type Person } from './attendee-search';
import { formatStamp } from './format';
import { DateTimeField, ErrorText, message } from './ui-shared';

type Credential = TicketRow['credentials'][number];

export function CredentialsSheet({
  eventId,
  timezone,
  ticket,
  onClose,
  onChanged,
  canIssue
}: {
  eventId: string;
  timezone: string;
  ticket: TicketRow;
  onClose: () => void;
  onChanged: () => void;
  canIssue: boolean;
}) {
  const [editorTimezone] = useState(timezone);
  const [person, setPerson] = useState<Person | null>(null);
  const search = useAttendeeSearch(eventId, ticket.visibility === 'INVITE_ONLY' && canIssue);
  const [expiresAt, setExpiresAt] = useState('');
  const [secret, setSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState<Credential | null>(null);
  const [revoking, setRevoking] = useState<Credential | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const secretBox = useRef<HTMLDivElement>(null);

  // The button that made it is further down, so bring the one-time secret into view.
  useEffect(() => {
    if (secret) secretBox.current?.scrollIntoView({ block: 'nearest' });
  }, [secret]);

  async function run(body: object, operation: 'credential' | 'revoke') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await ticketRequest<{ secret?: string }>(eventId, operation, body);
      // Revoking returns no secret and must not clear one still waiting to be copied.
      if (result.secret) {
        setSecret(result.secret);
        setCopied(false);
      }
    } catch (err) {
      setError(message(err, 'Could not update credentials.'));
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  function close() {
    if (busy) return;
    if (secret) setLeaving(true);
    else onClose();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setError('Could not copy. Select the text and copy it by hand.');
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && close()}>
      <SheetContent className='overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-lg'>
        <SheetHeader className='p-0'>
          <SheetTitle>Credentials for {ticket.name}</SheetTitle>
          <SheetDescription>
            Invite links and access codes unlock this ticket on the public page. A new secret is
            shown once.
          </SheetDescription>
        </SheetHeader>

        {secret && (
          <div
            ref={secretBox}
            role='status'
            className='bg-muted mt-4 space-y-2 rounded-xl border p-4'
          >
            <p className='text-sm font-semibold'>Copy this now. It cannot be shown again.</p>
            <p className='bg-background rounded-lg border px-3 py-2 font-mono text-sm break-all select-all'>
              {secret}
            </p>
            <p className='text-muted-foreground text-xs'>
              {ticket.visibility === 'ACCESS_CODE'
                ? 'Share this code with the attendee.'
                : 'Share this private link with the attendee.'}
            </p>
            <div className='flex gap-2'>
              <Button onClick={copy}>{copied ? 'Copied' : 'Copy secret'}</Button>
              <Button variant='outline' onClick={() => setSecret('')}>
                I have saved it
              </Button>
            </div>
          </div>
        )}

        <section className='mt-4 space-y-3'>
          <h3 className='text-base font-semibold'>Active credentials</h3>
          {ticket.credentials.length === 0 && (
            <p className='text-muted-foreground text-sm'>No credentials yet.</p>
          )}
          <ul className='flex flex-col gap-2'>
            {ticket.credentials.map((credential) => (
              <li key={credential.id} className='bg-card rounded-xl border px-4 py-3'>
                <p className='font-medium break-words'>
                  {credential.attendeeName ?? 'Anyone with the secret'}
                </p>
                <p className='text-muted-foreground text-xs'>
                  {credential.expiresAt
                    ? `Expires ${formatStamp(credential.expiresAt, timezone)}`
                    : 'Does not expire'}
                </p>
                <div className='mt-1 flex gap-1'>
                  <button
                    type='button'
                    disabled={busy}
                    className='text-primary min-h-11 px-2 text-sm underline'
                    onClick={() => setRotating(credential)}
                  >
                    Rotate
                  </button>
                  <button
                    type='button'
                    disabled={busy}
                    className='text-destructive min-h-11 px-2 text-sm underline'
                    onClick={() => setRevoking(credential)}
                  >
                    Revoke
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className='mt-4 space-y-4 border-t pt-4'>
          <h3 className='text-base font-semibold'>New credential</h3>
          {ticket.visibility === 'INVITE_ONLY' && canIssue ? (
            <Field label='Attendee' hint='Required for an invitation.'>
              <SearchSelect
                searchLabel='Search attendees'
                placeholder='Select attendee'
                options={search.people.map((p) => ({ value: p.id, label: p.name }))}
                value={person?.id ?? ''}
                selectedLabel={person?.name}
                onSearchChange={search.setQuery}
                onValueChange={(id) => setPerson(search.people.find((p) => p.id === id) ?? null)}
              />
            </Field>
          ) : (
            <p className='text-muted-foreground text-sm'>
              {ticket.visibility === 'INVITE_ONLY'
                ? 'Attendee access is required to create invitations.'
                : 'This credential is shared with anyone who has it.'}
            </p>
          )}
          <DateTimeField
            label='Expires'
            timezone={editorTimezone}
            value={expiresAt}
            onChange={setExpiresAt}
            hint={`Optional. Event time zone: ${editorTimezone}`}
          />
          <ErrorText>{error || search.error}</ErrorText>
          <Button
            disabled={busy || (ticket.visibility === 'INVITE_ONLY' && (!canIssue || !person))}
            onClick={() =>
              run(
                {
                  ticketId: ticket.id,
                  timezone: editorTimezone,
                  ...(person ? { attendeeId: person.id } : {}),
                  ...(expiresAt ? { expiresAt: expiresAt } : {})
                },
                'credential'
              )
            }
          >
            {busy ? 'Working…' : 'Create credential'}
          </Button>
        </section>

        {rotating && (
          <ConfirmDialog
            title='Rotate this credential?'
            description='The current link or code stops working at once, and you get a new one to share.'
            confirmLabel='Rotate'
            confirmDisabled={busy}
            onCancel={() => setRotating(null)}
            onConfirm={async () => {
              const target = rotating;
              setRotating(null);
              await run({ ticketId: ticket.id, rotateId: target.id }, 'credential');
            }}
          />
        )}
        {leaving && (
          <ConfirmDialog
            title='Close without saving the secret?'
            description='It cannot be shown again.'
            confirmLabel='Close anyway'
            onCancel={() => setLeaving(false)}
            onConfirm={onClose}
          />
        )}
        {revoking && (
          <ConfirmDialog
            title='Revoke this credential?'
            description='Anyone using it will no longer unlock the ticket. This cannot be undone.'
            confirmLabel='Revoke'
            confirmDisabled={busy}
            onCancel={() => setRevoking(null)}
            onConfirm={async () => {
              const target = revoking;
              setRevoking(null);
              await run({ id: target.id }, 'revoke');
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
