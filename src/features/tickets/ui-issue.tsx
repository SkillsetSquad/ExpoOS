'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Select } from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { Field } from '@/features/workspace/components/forms';
import { ticketRequest, type TicketDashboard, type TicketRow } from './api';
import { useAttendeeSearch, type Person } from './attendee-search';
import { Checkbox, ErrorText, message } from './ui-shared';

const allowed = (t: TicketRow) =>
  t.status === 'AVAILABLE' || (t.status === 'SOLD_OUT' && t.reason === 'Event capacity reached');

export function IssueSheet({
  eventId,
  tickets,
  initialTicketId,
  initialAttendeeId,
  onClose
}: {
  eventId: string;
  tickets: TicketRow[];
  initialTicketId?: string;
  initialAttendeeId?: string;
  onClose: () => void;
}) {
  const [currentTickets, setCurrentTickets] = useState(tickets);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(true);
  const [ticketId, setTicketId] = useState(initialTicketId ?? '');
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [attendeeId, setAttendeeId] = useState(initialAttendeeId ?? '');
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const {
    people,
    setQuery,
    error: searchError
  } = useAttendeeSearch(eventId, true, initialAttendeeId);
  const [refreshError, setRefreshError] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [complimentary, setComplimentary] = useState(false);
  const [token, setToken] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ status: 'pending' | 'issued'; code?: string } | null>(
    null
  );
  const requestId = useRef(crypto.randomUUID());

  // Remember the attendee the roster sent here, so a later search does not lose them.
  const fromRoster =
    !selectedPerson && attendeeId === initialAttendeeId
      ? people.find((person) => person.id === initialAttendeeId)
      : undefined;
  if (fromRoster) setSelectedPerson(fromRoster);

  const ticket = currentTickets.find((t) => t.id === ticketId);
  const paid = ticket?.pricing === 'PAID';
  const chosen = selectedPerson?.id === attendeeId ? selectedPerson : undefined;
  const registered = mode === 'existing' && chosen?.registered === true;
  const canIssue =
    !!ticket && allowed(ticket) && (ticket.reason !== 'Event capacity reached' || registered);

  useEffect(() => {
    let active = true;
    ticketRequest<TicketDashboard>(eventId, `dashboard?refresh=${refreshVersion}`)
      .then((data) => {
        if (!active) return;
        setCurrentTickets(data.tickets.filter((t) => !t.archived));
        setRefreshError('');
      })
      .catch((err) => {
        if (active) setRefreshError(message(err, 'Could not refresh availability.'));
      })
      .finally(() => {
        if (active) setRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, refreshVersion]);

  useEffect(() => {
    const now = Date.now();
    const future = currentTickets
      .flatMap((t) => [t.salesStartAt, t.salesEndAt])
      .filter((value): value is string => !!value)
      .map((value) => Date.parse(value))
      .filter((time) => time > now);
    if (!future.length) return;
    const timer = setTimeout(
      () => {
        setRefreshing(true);
        setRefreshVersion((n) => n + 1);
      },
      Math.min(Math.min(...future) - now + 100, 2147483647)
    );
    return () => clearTimeout(timer);
  }, [currentTickets]);

  function validate() {
    if (!ticketId) return 'Choose a ticket.';
    if (!ticket || !allowed(ticket))
      return 'This ticket is currently unavailable. Refresh availability and choose another ticket.';
    if (ticket.reason === 'Event capacity reached' && !registered)
      return 'Choose an attendee already registered for this event.';
    if (mode === 'existing' && !attendeeId) return 'Choose an attendee.';
    if (mode === 'new' && (!firstName.trim() || !email.trim()))
      return 'Enter a first name and an email.';
    return '';
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || refreshing) return;
    const problem = validate();
    setError(problem);
    if (problem) return;
    if (complimentary && paid) setConfirming(true);
    else void issue();
  }

  async function issue() {
    if (busy || refreshing) return;
    const problem = validate();
    if (problem || !canIssue) {
      setError(problem || 'This ticket is currently unavailable.');
      return;
    }
    setConfirming(false);
    setBusy(true);
    setError('');
    try {
      const body = {
        ticketId,
        ...(mode === 'existing'
          ? { attendeeId }
          : { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim() }),
        complimentary,
        requestId: requestId.current,
        ...(token.trim() ? { token: token.trim() } : {})
      };
      setResult(
        await ticketRequest<{ status: 'pending' | 'issued'; code?: string }>(eventId, 'issue', body)
      );
    } catch (err) {
      setError(message(err, 'Could not issue the ticket.'));
    } finally {
      setBusy(false);
    }
  }

  const options = people.map((p) => ({
    value: p.id,
    label: p.registered ? p.name : `${p.name} (not registered)`
  }));

  return (
    <Sheet open onOpenChange={(open) => !open && !busy && onClose()}>
      <SheetContent className='overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-lg'>
        <SheetHeader className='p-0'>
          <SheetTitle>Issue ticket</SheetTitle>
          <SheetDescription>Give a ticket to one person.</SheetDescription>
        </SheetHeader>
        {result ? (
          <div className='mt-4 space-y-4'>
            <p role='status' className='text-sm'>
              {result.status === 'pending'
                ? 'The request is waiting for approval. Find it under Approvals.'
                : 'Ticket issued.'}
            </p>
            {result.code && (
              <p className='bg-muted rounded-lg px-3 py-2 font-mono text-sm break-all'>
                {result.code}
              </p>
            )}
            <Button onClick={onClose}>Done</Button>
          </div>
        ) : (
          <form onSubmit={submit} className='mt-4 flex flex-col gap-4'>
            <Field label='Ticket'>
              <Select
                options={currentTickets.map((t) => ({
                  value: t.id,
                  label: `${t.name} — ${t.reason}`,
                  disabled: !allowed(t)
                }))}
                value={ticketId}
                onValueChange={(v) => {
                  setTicketId(v);
                  if (currentTickets.find((t) => t.id === v)?.pricing !== 'PAID')
                    setComplimentary(false);
                }}
              />
            </Field>
            <Button
              type='button'
              variant='outline'
              disabled={refreshing}
              onClick={() => {
                setRefreshing(true);
                setRefreshVersion((n) => n + 1);
              }}
            >
              {refreshing ? 'Refreshing availability…' : 'Refresh availability'}
            </Button>
            {ticket && (
              <p className='text-muted-foreground text-sm'>
                {ticket.reason}
                {ticket.reason === 'Event capacity reached'
                  ? ' — available only for an existing registered attendee.'
                  : ''}
              </p>
            )}
            <Field label='Issue to'>
              <Select
                options={[
                  { value: 'existing', label: 'Existing attendee' },
                  { value: 'new', label: 'New person' }
                ]}
                value={mode}
                onValueChange={(v) => setMode(v as 'existing' | 'new')}
              />
            </Field>
            {mode === 'existing' ? (
              <Field label='Attendee'>
                <SearchSelect
                  searchLabel='Search attendees'
                  placeholder='Select attendee'
                  options={options}
                  value={attendeeId}
                  selectedLabel={
                    chosen?.name ??
                    (attendeeId && attendeeId === initialAttendeeId
                      ? 'Attendee from roster'
                      : undefined)
                  }
                  onSearchChange={setQuery}
                  onValueChange={(id) => {
                    setAttendeeId(id);
                    setSelectedPerson(people.find((person) => person.id === id) ?? null);
                  }}
                />
              </Field>
            ) : (
              <>
                <Field label='First name'>
                  <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                </Field>
                <Field label='Last name'>
                  <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </Field>
                <Field label='Email'>
                  <Input type='email' value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
              </>
            )}
            <Checkbox
              label='Complimentary'
              hint={
                paid
                  ? 'This ticket is paid. You will be asked to confirm it is free.'
                  : 'No charge.'
              }
              checked={complimentary}
              onChange={(e) => setComplimentary(e.target.checked)}
            />
            <Field
              label='Invitation token'
              hint='Optional. Only for tickets unlocked with a private invite.'
            >
              <Input value={token} onChange={(e) => setToken(e.target.value)} autoComplete='off' />
            </Field>
            <ErrorText>{error || searchError || refreshError}</ErrorText>
            <div className='flex justify-end gap-2'>
              <Button type='button' variant='outline' disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type='submit' disabled={busy || refreshing || (!!ticketId && !canIssue)}>
                {busy ? 'Issuing…' : 'Issue ticket'}
              </Button>
            </div>
          </form>
        )}
        {confirming && (
          <ConfirmDialog
            title='Issue a paid ticket for free?'
            description={`${ticket?.name ?? 'This ticket'} normally costs money. The attendee will not be charged.`}
            confirmLabel='Issue as complimentary'
            confirmDisabled={busy || refreshing || !canIssue}
            onConfirm={issue}
            onCancel={() => setConfirming(false)}
          >
            {() =>
              refreshing ? (
                <p role='status' className='text-muted-foreground text-sm'>
                  Refreshing availability. Please wait before issuing.
                </p>
              ) : !canIssue ? (
                <p role='status' className='text-muted-foreground text-sm'>
                  {validate() || 'This ticket is currently unavailable.'} Cancel to update the form.
                </p>
              ) : null
            }
          </ConfirmDialog>
        )}
      </SheetContent>
    </Sheet>
  );
}
