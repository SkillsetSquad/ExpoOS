'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { request, personPath, type RosterItem, type Roster as RosterData } from './api';
import { RegistrationDetails } from './registration-details';
import { sourceLabel } from './labels';

const Register = dynamic(() => import('./register'));

const action = 'text-muted-foreground min-h-11 px-2 text-xs underline';

function RosterRow({
  item,
  canManage,
  manager,
  onCancel,
  eventId
}: {
  item: RosterItem;
  canManage: boolean;
  manager: boolean;
  onCancel: () => void;
  eventId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const active = !item.cancelledAt;
  return (
    <li className={`bg-card rounded-xl border px-4 py-3 ${active ? '' : 'opacity-60'}`}>
      <div className='flex items-center justify-between gap-2'>
        <div className='min-w-0'>
          <p className='text-primary font-medium break-words'>
            {item.firstName} {item.lastName}
          </p>
          <p className='text-muted-foreground text-xs'>{active ? 'Active' : 'Cancelled'}</p>
          {item.ticket && <p className='text-muted-foreground text-sm'>{item.ticket.name}</p>}
        </div>
        <div className='flex items-center gap-1'>
          {canManage && (
            <button type='button' className={action} onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Less' : 'More'}
            </button>
          )}
          {canManage && active && (
            <button type='button' className={action + ' text-destructive'} onClick={onCancel}>
              Cancel
            </button>
          )}
          {canManage && active && !item.ticket && item.attendeeId && (
            <Link
              className='text-primary flex min-h-11 items-center px-2 text-xs underline'
              href={'/admin/dashboard/events/' + eventId + '/tickets?attendee=' + item.attendeeId}
            >
              Issue ticket
            </Link>
          )}
          {manager && item.attendeeId && (
            <Link
              href={personPath(item.attendeeId)}
              className='text-primary flex min-h-11 items-center px-2 text-xs underline'
            >
              Profile
            </Link>
          )}
        </div>
      </div>
      {canManage && expanded && (
        <div className='text-muted-foreground mt-2 space-y-2 border-t pt-2 text-sm'>
          <p className='break-words'>{item.email}</p>
          {item.ticket?.code && (
            <p>
              Ticket code <code className='break-all'>{item.ticket.code}</code>
            </p>
          )}
          <p>Source: {sourceLabel(item.source ?? '')}</p>
          {item.registeredAt && (
            <p>Registered: {new Date(item.registeredAt).toLocaleDateString()}</p>
          )}
          {item.cancelledAt && (
            <p className='text-destructive'>
              Cancelled: {new Date(item.cancelledAt).toLocaleDateString()}
            </p>
          )}
          <div className='text-foreground'>
            <RegistrationDetails snapshot={item.snapshot} answers={item.answers} />
          </div>
        </div>
      )}
    </li>
  );
}

export default function Roster({
  eventId,
  eventName,
  initial
}: {
  eventId: string;
  eventName: string;
  initial: RosterData;
}) {
  const [data, setData] = useState(initial);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const version = useRef(0);
  const [loadError, setLoadError] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [cancelTarget, setCancelTarget] = useState<RosterItem | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [showRegister, setShowRegister] = useState(false);

  const load = useCallback(async () => {
    const n = ++version.current;
    try {
      const loaded = await request<RosterData>(
        `list?q=${encodeURIComponent(q)}&page=${page}`,
        undefined,
        eventId
      );
      if (n !== version.current) return;
      setData(loaded);
      setLoadError('');
    } catch (err) {
      if (n === version.current)
        setLoadError(err instanceof Error ? err.message : 'Failed to load the list.');
    }
  }, [eventId, q, page]);

  useEffect(() => {
    const timer = setTimeout(load, 120);
    return () => clearTimeout(timer);
  }, [load]);

  async function cancel() {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    setCancelError('');
    try {
      await request('cancel', { registrationId: cancelTarget.id }, eventId);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Cancel failed.');
    }
    // Closed either way: a message behind an open dialog cannot be read.
    setCancelTarget(null);
    setCancelling(false);
    await load();
  }

  const { items, total, manager, canManage } = data;
  const totalPages = Math.ceil(total / 25);
  const search = canManage ? 'Search name, email or phone…' : 'Search by name…';
  const error = cancelError || loadError;

  return (
    <PageShell
      title={`${eventName} — Attendees`}
      description={`${total} registration${total !== 1 ? 's' : ''}`}
      actions={
        canManage ? (
          <div className='flex flex-wrap gap-2'>
            {manager && (
              <Link
                className='text-primary inline-flex min-h-11 items-center underline'
                href={'/admin/dashboard/attendees?mode=link&eventId=' + eventId}
              >
                Add from Directory
              </Link>
            )}
            <Button onClick={() => setShowRegister(true)}>+ Register</Button>
          </div>
        ) : undefined
      }
    >
      <Input
        aria-label={search}
        placeholder={search}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
      />
      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      )}
      {items.length === 0 && (
        <p className='text-muted-foreground py-6 text-center text-sm'>
          {q ? 'No registrations match.' : 'No registrations yet.'}
        </p>
      )}
      <ul className='flex flex-col gap-2'>
        {items.map((item) => (
          <RosterRow
            key={item.id}
            item={item}
            eventId={eventId}
            canManage={canManage}
            manager={manager}
            onCancel={() => {
              setCancelError('');
              setCancelTarget(item);
            }}
          />
        ))}
      </ul>
      {totalPages > 1 && (
        <div className='flex items-center justify-center gap-2'>
          <Button variant='outline' disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className='text-muted-foreground text-sm'>
            Page {page} of {totalPages}
          </span>
          <Button variant='outline' disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
      {cancelTarget && (
        <ConfirmDialog
          title='Cancel Registration'
          description={`Cancel registration for ${cancelTarget.firstName} ${cancelTarget.lastName}? This cannot be undone.`}
          confirmLabel={cancelling ? 'Cancelling…' : 'Cancel Registration'}
          confirmDisabled={cancelling}
          onCancel={() => setCancelTarget(null)}
          onConfirm={cancel}
        />
      )}
      {showRegister && (
        <Register
          manager={manager}
          events={[{ id: eventId, name: eventName }]}
          onClose={() => setShowRegister(false)}
          onSaved={() => {
            setShowRegister(false);
            void load();
          }}
        />
      )}
    </PageShell>
  );
}
