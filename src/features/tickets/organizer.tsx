'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { eventPath } from '@/features/workspace/model';
import { useRouter } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { ticketRequest, visibilityLabels, type TicketDashboard, type TicketRow } from './api';
import { CapacityPanel } from './ui-capacity';
import { CategoryPanel } from './ui-categories';
import { CredentialsSheet } from './ui-credentials';
import { TicketEditor } from './ui-editor';
import { IssueSheet } from './ui-issue';
import { RequestsPanel } from './ui-requests';
import { priceText } from './format';
import { ErrorText, StatusTag, message } from './ui-shared';

type Sheet =
  | { kind: 'edit'; ticket?: TicketRow }
  | { kind: 'issue'; ticketId?: string; attendeeId?: string }
  | { kind: 'credentials'; ticketId: string }
  | null;

const link = 'text-primary min-h-11 px-2 text-sm underline disabled:opacity-50';

export default function Organizer({
  data,
  initialAttendeeId
}: {
  data: TicketDashboard;
  initialAttendeeId?: string;
}) {
  const { event, canConfigure, canIssue, tickets, categories } = data;
  const [sheet, setSheet] = useState<Sheet>(
    initialAttendeeId && canIssue ? { kind: 'issue', attendeeId: initialAttendeeId } : null
  );
  const [archiving, setArchiving] = useState<TicketRow | null>(null);
  const [sending, setSending] = useState(false);
  // Stays busy until the refreshed data arrives, so an action cannot resend an old revision.
  const [refreshing, startRefresh] = useTransition();
  const busy = sending || refreshing;
  const [error, setError] = useState('');
  const [listRevision, setListRevision] = useState(0);
  const router = useRouter();

  // Reservations come and go on their own while the public can register.
  const live = data.capacity.publicCheckout || data.capacity.held > 0;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 30_000);
    return () => clearInterval(timer);
  }, [live, router]);

  function reload(done?: () => void) {
    setListRevision((n) => n + 1);
    startRefresh(() => {
      router.refresh();
      done?.();
    });
  }

  async function act(operation: string, body: object) {
    if (busy) return;
    setSending(true);
    setError('');
    try {
      await ticketRequest(event.id, operation, body);
      reload();
    } catch (err) {
      setError(message(err, 'Could not complete the action.'));
      // Someone else may have changed it, so show what is saved now.
      reload();
    } finally {
      setSending(false);
    }
  }

  function closeIssueSheet() {
    setSheet(null);
    // Without this, reloading the page would open the sheet again.
    if (initialAttendeeId) window.history.replaceState(null, '', window.location.pathname);
    // The ticket may have been issued even if the reply never arrived.
    reload();
  }

  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? '';
  const active = tickets.filter((t) => !t.archived);
  const inventory = active.reduce((sum, t) => sum + t.inventory, 0);
  const editing =
    sheet?.kind === 'credentials' ? tickets.find((t) => t.id === sheet.ticketId) : undefined;

  function actions(ticket: TicketRow) {
    if (ticket.archived) return null;
    const toggle =
      ticket.control === 'OPEN'
        ? { label: 'Pause', control: 'PAUSED' }
        : { label: ticket.control === 'PAUSED' ? 'Resume' : 'Open sales', control: 'OPEN' };
    return (
      <div className='flex flex-wrap items-center'>
        {canConfigure && (
          <button type='button' className={link} onClick={() => setSheet({ kind: 'edit', ticket })}>
            Edit
          </button>
        )}
        {canIssue && (
          <button
            type='button'
            className={link}
            onClick={() => setSheet({ kind: 'issue', ticketId: ticket.id })}
          >
            Issue
          </button>
        )}
        {canConfigure && ['HIDDEN', 'INVITE_ONLY', 'ACCESS_CODE'].includes(ticket.visibility) && (
          <button
            type='button'
            className={link}
            onClick={() => setSheet({ kind: 'credentials', ticketId: ticket.id })}
          >
            Credentials
          </button>
        )}
        {canConfigure && (
          <button
            type='button'
            className={link}
            disabled={busy}
            onClick={() =>
              act('state', { id: ticket.id, revision: ticket.revision, control: toggle.control })
            }
          >
            {toggle.label}
          </button>
        )}
        {canConfigure && (
          <button
            type='button'
            className={link + ' text-destructive'}
            onClick={() => setArchiving(ticket)}
          >
            Archive
          </button>
        )}
      </div>
    );
  }

  return (
    <PageShell
      title={`${event.name} — Tickets`}
      description={`${active.length} ticket${active.length === 1 ? '' : 's'}. Times use ${event.timezone}.`}
      actions={
        <div className='flex flex-wrap gap-2'>
          {canIssue && (
            <Button variant='outline' onClick={() => setSheet({ kind: 'issue' })}>
              Issue ticket
            </Button>
          )}
          {canConfigure && (
            <Link
              className='text-primary inline-flex min-h-11 items-center px-2 text-sm underline'
              href={eventPath(event.id, 'tickets') + '/forms'}
            >
              Registration forms
            </Link>
          )}
          {canConfigure && <Button onClick={() => setSheet({ kind: 'edit' })}>New ticket</Button>}
        </div>
      }
    >
      {event.slug && (
        <a
          className='text-primary inline-flex min-h-11 items-center self-start text-sm underline'
          href={`/events/${encodeURIComponent(event.slug)}/tickets`}
          target='_blank'
          rel='noreferrer'
        >
          View public catalogue
        </a>
      )}
      <CapacityPanel data={data} inventory={inventory} onChanged={() => reload()} />

      <ErrorText>{error}</ErrorText>

      <section aria-labelledby='tickets-heading' className='space-y-3'>
        <h2 id='tickets-heading' className='text-base font-semibold'>
          Tickets
        </h2>
        {tickets.length === 0 && (
          <p className='text-muted-foreground rounded-xl border border-dashed py-8 text-center text-sm'>
            No tickets yet.{canConfigure ? ' Use New ticket to add one.' : ''}
          </p>
        )}
        {tickets.length > 0 && (
          <>
            <div className='bg-card hidden rounded-xl border md:block'>
              <Table>
                <TableHeader>
                  <TableRow className='bg-muted hover:bg-muted'>
                    <TableHead>Ticket</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead>Issued</TableHead>
                    <TableHead>Visibility</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tickets.map((ticket) => (
                    <TableRow key={ticket.id} className={ticket.archived ? 'opacity-60' : ''}>
                      <TableCell className='font-semibold'>
                        <span className='flex items-center gap-2'>
                          <span
                            aria-hidden
                            className='size-3 shrink-0 rounded-full border'
                            style={{ backgroundColor: ticket.colour }}
                          />
                          {ticket.name}
                        </span>
                      </TableCell>
                      <TableCell>{categoryName(ticket.categoryId) || 'None'}</TableCell>
                      <TableCell className='tabular-nums'>{priceText(ticket)}</TableCell>
                      <TableCell className='tabular-nums'>
                        {ticket.issued} / {ticket.inventory}
                        {ticket.held > 0 && (
                          <span className='text-muted-foreground block text-xs'>
                            {ticket.held} reserved
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{visibilityLabels[ticket.visibility]}</TableCell>
                      <TableCell>
                        <StatusTag status={ticket.status} />
                        {ticket.reason && (
                          <span className='text-muted-foreground block text-xs whitespace-normal'>
                            {ticket.reason}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{actions(ticket)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ul className='flex flex-col gap-2 md:hidden'>
              {tickets.map((ticket) => (
                <li
                  key={ticket.id}
                  className={`bg-card rounded-xl border px-4 py-3 ${ticket.archived ? 'opacity-60' : ''}`}
                >
                  <div className='flex items-start justify-between gap-2'>
                    <p className='flex min-w-0 items-center gap-2 font-semibold break-words'>
                      <span
                        aria-hidden
                        className='size-3 shrink-0 rounded-full border'
                        style={{ backgroundColor: ticket.colour }}
                      />
                      {ticket.name}
                    </p>
                    <span className='shrink-0 text-sm'>
                      <StatusTag status={ticket.status} />
                    </span>
                  </div>
                  {ticket.reason && (
                    <p className='text-muted-foreground text-xs'>{ticket.reason}</p>
                  )}
                  <dl className='text-muted-foreground mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm'>
                    <dt>Price</dt>
                    <dd className='text-foreground tabular-nums'>{priceText(ticket)}</dd>
                    <dt>Issued</dt>
                    <dd className='text-foreground tabular-nums'>
                      {ticket.issued} / {ticket.inventory}
                      {ticket.held > 0 && ` · ${ticket.held} reserved`}
                    </dd>
                    <dt>Visibility</dt>
                    <dd className='text-foreground'>{visibilityLabels[ticket.visibility]}</dd>
                    {ticket.categoryId && (
                      <>
                        <dt>Category</dt>
                        <dd className='text-foreground'>{categoryName(ticket.categoryId)}</dd>
                      </>
                    )}
                  </dl>
                  <div className='mt-1'>{actions(ticket)}</div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {canConfigure && (
        <CategoryPanel eventId={event.id} categories={categories} onChanged={() => reload()} />
      )}
      {canIssue && (
        <RequestsPanel
          revision={listRevision}
          eventId={event.id}
          canConfigure={canConfigure}
          tickets={data.tickets}
          onChanged={() => reload()}
        />
      )}

      {sheet?.kind === 'edit' && (
        <TicketEditor
          eventId={event.id}
          timezone={event.timezone}
          currency={event.currency}
          categories={categories}
          allocations={data.capacity.allocations}
          ticket={sheet.ticket}
          onClose={() => setSheet(null)}
          onRefresh={() => reload()}
          onSaved={() => {
            setSheet(null);
            reload();
          }}
        />
      )}
      {sheet?.kind === 'issue' && (
        <IssueSheet
          eventId={event.id}
          tickets={tickets.filter((t) => !t.archived)}
          initialTicketId={sheet.ticketId}
          initialAttendeeId={sheet.attendeeId}
          onClose={closeIssueSheet}
        />
      )}
      {editing && (
        <CredentialsSheet
          eventId={event.id}
          timezone={event.timezone}
          canIssue={canIssue}
          ticket={editing}
          onClose={() => setSheet(null)}
          onChanged={() => reload()}
        />
      )}
      {archiving && (
        <ConfirmDialog
          title={`Archive ${archiving.name}?`}
          description='It leaves sales and the public page. Issued tickets stay valid.'
          confirmLabel='Archive ticket'
          confirmDisabled={busy}
          onCancel={() => setArchiving(null)}
          onConfirm={async () => {
            const target = archiving;
            setArchiving(null);
            await act('state', { id: target.id, revision: target.revision, control: 'ARCHIVED' });
          }}
        />
      )}
    </PageShell>
  );
}
