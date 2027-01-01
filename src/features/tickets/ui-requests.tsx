'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/features/workspace/components/forms';
import { ticketRequest, type IssuedTicket, type TicketRequest } from './api';
import { Checkbox, ErrorText, message, textareaClass } from './ui-shared';

type Action =
  | { kind: 'approve'; request: TicketRequest }
  | { kind: 'decline'; request: TicketRequest }
  | { kind: 'void'; issuance: IssuedTicket };

const pageSize = 25;

/** One page of a list, fetched again when `revision` changes. */
function useTicketList<Item>(eventId: string, kind: 'requests' | 'issuances', revision: number) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Item[]; total: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    ticketRequest<{ items: Item[]; total: number }>(
      eventId,
      `list?kind=${kind}&page=${page}&revision=${revision}`
    )
      .then((result) => {
        if (!active) return;
        setData(result);
        setError('');
        setPage((current) => Math.min(current, Math.max(1, Math.ceil(result.total / pageSize))));
      })
      .catch((err) => {
        if (active) setError(message(err, 'Could not load this list.'));
      });
    return () => {
      active = false;
    };
  }, [eventId, kind, page, revision]);
  const { items = [], total = 0 } = data ?? {};
  return { items, total, page, setPage, loading: !data && !error, error };
}

export function RequestsPanel({
  eventId,
  canConfigure,
  revision,
  onChanged
}: {
  eventId: string;
  canConfigure: boolean;
  revision: number;
  onChanged: () => void;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [complimentary, setComplimentary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requests = useTicketList<TicketRequest>(eventId, 'requests', revision);
  const issued = useTicketList<IssuedTicket>(eventId, 'issuances', revision);

  function open(next: Action) {
    setError('');
    setReason('');
    setComplimentary(false);
    setAction(next);
  }

  async function send(operation: string, body: object) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await ticketRequest(eventId, operation, body);
      setAction(null);
      onChanged();
    } catch (err) {
      // A decline keeps its dialog, so the typed reason is not lost.
      if (operation !== 'decide' || action?.kind !== 'decline') setAction(null);
      setError(message(err, 'Could not complete the action.'));
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  function approve(request: TicketRequest) {
    if (request.pricing === 'PAID') open({ kind: 'approve', request });
    else void send('decide', { id: request.id, approve: true });
  }

  const pending = requests.items.filter((r) => r.status === 'pending');
  const decided = requests.items.filter((r) => r.status !== 'pending');

  return (
    <div className='grid gap-4 lg:grid-cols-2'>
      <section className='bg-card space-y-3 rounded-xl border p-4 sm:p-5'>
        <h2 className='text-base font-semibold'>Approvals</h2>
        <ListState list={requests} />
        {!requests.loading && !requests.error && pending.length === 0 && requests.page === 1 && (
          <p className='text-muted-foreground text-sm'>No requests waiting.</p>
        )}
        <ul className='flex flex-col gap-2'>
          {pending.map((request) => (
            <li key={request.id} className='rounded-xl border px-4 py-3'>
              <p className='font-medium break-words'>{request.attendeeName}</p>
              <p className='text-muted-foreground text-sm break-words'>{request.ticketName}</p>
              {canConfigure && (
                <div className='mt-2 flex gap-2'>
                  <Button disabled={busy} onClick={() => approve(request)}>
                    Approve
                  </Button>
                  <Button
                    variant='outline'
                    disabled={busy}
                    onClick={() => open({ kind: 'decline', request })}
                  >
                    Decline
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {decided.length > 0 && (
          <div className='space-y-1 border-t pt-3'>
            <h3 className='text-sm font-semibold'>Decided</h3>
            <ul className='text-muted-foreground space-y-1 text-sm'>
              {decided.map((request) => (
                <li key={request.id} className='break-words'>
                  {request.attendeeName}, {request.ticketName}: {request.status}
                  {request.reason ? ` (${request.reason})` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Pagination page={requests.page} total={requests.total} onChange={requests.setPage} />
      </section>

      <section className='bg-card space-y-3 rounded-xl border p-4 sm:p-5'>
        <h2 className='text-base font-semibold'>Issued tickets</h2>
        <ListState list={issued} />
        {!issued.loading && !issued.error && issued.total === 0 && (
          <p className='text-muted-foreground text-sm'>No tickets issued yet.</p>
        )}
        <ul className='flex flex-col gap-2'>
          {issued.items.map((issuance) => (
            <li
              key={issuance.id}
              className='flex items-center justify-between gap-2 rounded-xl border px-4 py-3'
            >
              <div className='min-w-0'>
                <p className='font-medium break-words'>{issuance.attendeeName}</p>
                <p className='text-muted-foreground text-sm break-words'>{issuance.ticketName}</p>
                <p className='font-mono text-xs break-all'>{issuance.code}</p>
              </div>
              <button
                type='button'
                className='text-destructive min-h-11 shrink-0 px-2 text-sm underline'
                onClick={() => open({ kind: 'void', issuance })}
              >
                Void
              </button>
            </li>
          ))}
        </ul>
        <Pagination page={issued.page} total={issued.total} onChange={issued.setPage} />
      </section>

      <div className='lg:col-span-2'>
        <ErrorText>{action ? '' : error}</ErrorText>
      </div>

      {action?.kind === 'approve' && (
        <ConfirmDialog
          title={`Approve ${action.request.attendeeName}?`}
          description={`${action.request.ticketName} is a paid ticket.`}
          confirmLabel='Approve'
          confirmDisabled={busy || !complimentary}
          onCancel={() => setAction(null)}
          onConfirm={() => send('decide', { id: action.request.id, approve: true, complimentary })}
        >
          {() => (
            <Checkbox
              label='Approve as complimentary'
              hint={
                complimentary
                  ? 'Confirmed: this attendee will not be charged for this paid ticket.'
                  : 'Paid approvals are currently complimentary. Confirm to continue.'
              }
              checked={complimentary}
              onChange={(e) => setComplimentary(e.target.checked)}
            />
          )}
        </ConfirmDialog>
      )}
      {action?.kind === 'decline' && (
        <ConfirmDialog
          title={`Decline ${action.request.attendeeName}?`}
          description='Say why. The reason is kept with the request.'
          confirmLabel='Decline request'
          confirmDisabled={busy || !reason.trim()}
          onCancel={() => setAction(null)}
          onConfirm={() =>
            send('decide', { id: action.request.id, approve: false, reason: reason.trim() })
          }
        >
          {() => (
            <>
              <Field label='Reason'>
                <textarea
                  rows={3}
                  className={textareaClass}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <ErrorText>{error}</ErrorText>
            </>
          )}
        </ConfirmDialog>
      )}
      {action?.kind === 'void' && (
        <ConfirmDialog
          title='Void this ticket?'
          description={`${action.issuance.ticketName} for ${action.issuance.attendeeName} will stop working. This cannot be undone.`}
          confirmLabel='Void ticket'
          confirmDisabled={busy}
          onCancel={() => setAction(null)}
          onConfirm={() => send('void', { id: action.issuance.id })}
        />
      )}
    </div>
  );
}

function ListState({ list }: { list: { loading: boolean; error: string } }) {
  if (list.loading) return <p className='text-muted-foreground text-sm'>Loading…</p>;
  return <ErrorText>{list.error}</ErrorText>;
}

function Pagination({
  page,
  total,
  onChange
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className='flex items-center gap-2'>
      <Button variant='outline' disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </Button>
      <span className='text-muted-foreground text-sm'>
        Page {page} · {total} total
      </span>
      <Button
        variant='outline'
        disabled={page * pageSize >= total}
        onClick={() => onChange(page + 1)}
      >
        Next
      </Button>
    </div>
  );
}
