'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { panelClass } from '@/features/workspace/components/form-styles';
import { Field } from '@/features/workspace/components/forms';
import { formatDate } from '@/lib/calendar';
import {
  ticketRequest,
  type Allocation,
  type CapacityMovement,
  type CapacityView,
  type TicketDashboard,
  type WaitlistRow
} from './api';
import { Checkbox, ErrorText, message } from './ui-shared';

const countingOptions = [
  { value: 'PER_DAY', label: 'Per day' },
  { value: 'EVENT', label: 'Whole event' }
];
const countingHints: Record<Allocation['counting'], string> = {
  PER_DAY: 'This many people on each day. A multi-day pass uses a place on every day it covers.',
  EVENT: 'This many passes in total, however many days each one covers.'
};
const policyOptions = [
  { value: 'RELEASE', label: 'Free the place right away' },
  { value: 'KEEP', label: 'Keep it until staff releases it' }
];
const link = 'text-primary min-h-11 px-2 text-sm underline';

const dayText = (day: string) => formatDate(day, { dateStyle: 'medium' });
const limitText = (value: number | null) => (value === null ? 'No limit' : String(value));
const toText = (value: number | null) => (value === null ? '' : String(value));
const toLimit = (value: string) => (value.trim() === '' ? null : Number(value));
const wholeNumber = (value: string) => value.trim() === '' || /^\d+$/.test(value.trim());
const usage = (used: number, held: number, limit: number | null) =>
  `${used}${limit === null ? '' : ` of ${limit}`} registered${held ? ` · ${held} reserved` : ''}`;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className='min-w-0'>
      <p className='text-muted-foreground text-xs font-semibold'>{label}</p>
      <p className='text-xl font-bold tabular-nums'>{value}</p>
      {hint && <p className='text-muted-foreground text-xs'>{hint}</p>}
    </div>
  );
}

function FormSheet({
  title,
  description,
  onClose,
  onSubmit,
  children
}: {
  title: string;
  description: string;
  onClose: () => void;
  /** Throws to keep the sheet open and show why. */
  onSubmit: () => Promise<void>;
  children: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(message(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && !saving && onClose()}>
      <SheetContent className='overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-lg'>
        <SheetHeader className='p-0'>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className='mt-4 flex flex-col gap-4'>
          {children}
          <ErrorText>{error}</ErrorText>
          <div className='flex justify-end gap-2 pb-2'>
            <Button type='button' variant='outline' disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type='submit' disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function CountField({
  label,
  value,
  onChange,
  hint,
  placeholder
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <Input
        inputMode='numeric'
        value={value}
        placeholder={placeholder}
        aria-invalid={!wholeNumber(value)}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function LimitsSheet({
  eventId,
  total,
  view,
  onClose,
  onSaved
}: {
  eventId: string;
  total: number | null;
  view: CapacityView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [capacity, setCapacity] = useState(toText(total));
  const [daily, setDaily] = useState(toText(view.dailyCapacity));
  const [days, setDays] = useState(() =>
    Object.fromEntries(view.days.map((row) => [row.day, toText(row.override)]))
  );
  const [holdMinutes, setHoldMinutes] = useState(String(view.holdMinutes));
  const [lowStock, setLowStock] = useState(String(view.lowStockPercent));
  const [policy, setPolicy] = useState(view.cancellationPolicy);
  const [checkout, setCheckout] = useState(view.publicCheckout);
  // A one-day event needs only the daily limit, unless it has an override already.
  const perDay = view.days.length > 1 || view.days.some((row) => row.override !== null);

  async function save() {
    const values = [capacity, daily, holdMinutes, lowStock, ...Object.values(days)];
    if (!values.every(wholeNumber) || !holdMinutes.trim() || !lowStock.trim())
      throw new Error('Use whole numbers.');
    await ticketRequest(eventId, 'capacity', {
      capacity: toLimit(capacity),
      dailyCapacity: toLimit(daily),
      ...(perDay
        ? {
            days: view.days
              .filter((row) => days[row.day]?.trim())
              .map((row) => ({ day: row.day, capacity: Number(days[row.day]) }))
          }
        : {}),
      holdMinutes: Number(holdMinutes),
      lowStockPercent: Number(lowStock),
      cancellationPolicy: policy,
      publicCheckout: checkout
    });
    onSaved();
  }

  return (
    <FormSheet
      title='Capacity limits'
      description='How many people the event can take, and how reservations behave.'
      onClose={onClose}
      onSubmit={save}
    >
      <CountField
        label='Total registrations'
        hint='Everyone registered, across all days. Leave empty for no limit.'
        value={capacity}
        onChange={setCapacity}
      />
      <CountField
        label='Venue capacity per day'
        hint={
          view.days.length
            ? 'How many the venue holds on one day. Leave empty for no limit.'
            : 'Takes effect once the event has dates.'
        }
        value={daily}
        onChange={setDaily}
      />
      {perDay && (
        <fieldset className='space-y-3'>
          <legend className='text-sm font-medium'>Days that differ</legend>
          {view.days.map((row) => (
            <CountField
              key={row.day}
              label={dayText(row.day)}
              placeholder={daily.trim() || 'No limit'}
              value={days[row.day] ?? ''}
              onChange={(value) => setDays((current) => ({ ...current, [row.day]: value }))}
            />
          ))}
        </fieldset>
      )}
      <CountField
        label='Hold a reservation for (minutes)'
        value={holdMinutes}
        onChange={setHoldMinutes}
      />
      <CountField
        label='Warn when stock falls to (%)'
        hint='Owners, admins and the event manager are emailed. 0 warns only when sold out.'
        value={lowStock}
        onChange={setLowStock}
      />
      <Field label='When a registration is cancelled'>
        <Select
          options={policyOptions}
          value={policy}
          onValueChange={(value) => setPolicy(value as CapacityView['cancellationPolicy'])}
        />
      </Field>
      <Checkbox
        label='Public registration for free tickets'
        hint={
          view.emailReady
            ? 'Visitors register on the public page, confirm their email and receive a ticket code.'
            : 'Set up outgoing email under Organization first.'
        }
        checked={checkout}
        disabled={!view.emailReady && !checkout}
        onChange={(event) => setCheckout(event.target.checked)}
      />
    </FormSheet>
  );
}

function AllocationSheet({
  eventId,
  allocation,
  onClose,
  onSaved
}: {
  eventId: string;
  allocation?: Allocation;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(allocation?.name ?? '');
  const [capacity, setCapacity] = useState(allocation ? String(allocation.capacity) : '');
  const [counting, setCounting] = useState(allocation?.counting ?? 'PER_DAY');
  const [isDefault, setDefault] = useState(allocation?.isDefault ?? false);

  async function save() {
    if (!name.trim()) throw new Error('Give the allocation a name.');
    if (!capacity.trim() || !wholeNumber(capacity)) throw new Error('Use a whole number.');
    await ticketRequest(eventId, 'allocation', {
      ...(allocation ? { id: allocation.id } : {}),
      name: name.trim(),
      capacity: Number(capacity),
      counting,
      isDefault
    });
    onSaved();
  }

  return (
    <FormSheet
      title={allocation ? 'Edit allocation' : 'New allocation'}
      description='A share of the venue set aside, such as sponsors, staff or reserved seats.'
      onClose={onClose}
      onSubmit={save}
    >
      <Field label='Name'>
        <Input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      </Field>
      <CountField label='Places' value={capacity} onChange={setCapacity} />
      <Field label='Counted' hint={countingHints[counting]}>
        <Select
          options={countingOptions}
          value={counting}
          onValueChange={(value) => setCounting(value as Allocation['counting'])}
        />
      </Field>
      <Checkbox
        label='Use for registrations without a ticket'
        hint='Manual and imported registrations count here.'
        checked={isDefault}
        onChange={(event) => setDefault(event.target.checked)}
      />
    </FormSheet>
  );
}

type Open = { kind: 'limits' } | { kind: 'allocation'; allocation?: Allocation } | null;

const timeIn = (timeZone: string, instant: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone }).format(
    new Date(instant)
  );

type MovementPage = { items: CapacityMovement[]; nextCursor: string | null };
/** How many movements the dashboard sends with the event. */
const movementPage = 20;

function MovementHistory({
  eventId,
  timezone,
  latest
}: {
  eventId: string;
  timezone: string;
  latest: CapacityMovement[];
}) {
  const [older, setOlder] = useState<MovementPage>({
    items: [],
    nextCursor: latest.length === movementPage ? latest[latest.length - 1].id : null
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function loadOlder() {
    setBusy(true);
    setError('');
    try {
      const result = await ticketRequest<MovementPage>(
        eventId,
        'movements?cursor=' + older.nextCursor
      );
      setOlder((loaded) => ({
        items: [...loaded.items, ...result.items],
        nextCursor: result.nextCursor
      }));
    } catch (err) {
      setError(message(err, 'Could not load older movements.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className='space-y-2 border-t pt-2'>
      <summary className='flex min-h-11 cursor-pointer items-center text-base font-semibold'>
        Capacity movements
      </summary>
      <div className='overflow-x-auto'>
        <table className='min-w-full text-left text-sm'>
          <thead>
            <tr className='text-muted-foreground'>
              <th className='py-2 pr-3'>Activity</th>
              <th className='pr-3'>Scope</th>
              <th className='pr-3'>Reserved</th>
              <th className='pr-3'>Committed</th>
              <th className='pr-3'>Retained</th>
            </tr>
          </thead>
          <tbody className='divide-y'>
            {[...latest, ...older.items].map((row) => (
              <tr key={row.id}>
                <td className='py-2 pr-3'>
                  <span className='block font-medium first-letter:uppercase'>
                    {row.reason.toLowerCase().replaceAll('_', ' ')}
                  </span>
                  <time className='text-muted-foreground text-xs' dateTime={row.createdAt}>
                    {timeIn(timezone, row.createdAt)}
                  </time>
                </td>
                <td className='pr-3'>{row.scope}</td>
                <td className='tabular-nums'>{row.heldDelta}</td>
                <td className='tabular-nums'>{row.committedDelta}</td>
                <td className='tabular-nums'>{row.retainedDelta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {older.nextCursor && (
        <Button variant='outline' disabled={busy} onClick={loadOlder}>
          Load older
        </Button>
      )}
      <ErrorText>{error}</ErrorText>
    </details>
  );
}

export function CapacityPanel({
  data,
  inventory,
  onChanged
}: {
  data: TicketDashboard;
  inventory: number;
  onChanged: () => void;
}) {
  const { event, capacity: view, canConfigure } = data;
  const [sheet, setSheet] = useState<Open>(null);
  const [removing, setRemoving] = useState<Allocation | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [waitlistAction, setWaitlistAction] = useState<{
    row: WaitlistRow;
    action: 'offer' | 'cancel';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(operation: string, body: object) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await ticketRequest(event.id, operation, body);
    } catch (err) {
      setError(message(err, 'Could not complete the action.'));
    } finally {
      // Someone else may have changed it, so show what is saved now.
      onChanged();
      setBusy(false);
    }
  }

  const dayLimits = view.days.some((row) => row.capacity !== null);

  return (
    <section className={panelClass} aria-labelledby='capacity-heading'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 id='capacity-heading' className='text-base font-semibold'>
          Capacity
        </h2>
        {canConfigure && (
          <div className='flex flex-wrap gap-2'>
            <Button variant='outline' onClick={() => setSheet({ kind: 'allocation' })}>
              Add allocation
            </Button>
            <Button variant='outline' onClick={() => setSheet({ kind: 'limits' })}>
              Edit limits
            </Button>
          </div>
        )}
      </div>
      <div className='grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6'>
        <Stat label='Registered' value={String(event.registered)} />
        <Stat label='Reserved now' value={String(view.held)} hint='Checkouts in progress.' />
        <Stat
          label='Event capacity'
          value={limitText(event.capacity)}
          hint='Total registrations.'
        />
        <Stat
          label='Venue per day'
          value={limitText(view.dailyCapacity)}
          hint='Unless a day differs.'
        />
        <Stat
          label='Attendance goal'
          value={event.expectedAttendance === null ? 'Not set' : String(event.expectedAttendance)}
          hint='A target, not a limit.'
        />
        <Stat label='Ticket inventory' value={String(inventory)} hint='All types not archived.' />
      </div>

      {view.alerts.length > 0 && (
        <ul role='status' className='space-y-1 text-sm font-semibold'>
          {view.alerts.map((alert) => (
            <li
              key={alert.label}
              className={alert.level === 'SOLD_OUT' ? 'text-destructive' : 'text-warning'}
            >
              {alert.label}: {alert.level === 'SOLD_OUT' ? 'sold out' : `${alert.left} left`}
            </li>
          ))}
        </ul>
      )}
      {event.capacity !== null && inventory > event.capacity && (
        <p role='status' className='text-warning text-sm'>
          Ticket inventory ({inventory}) exceeds the event capacity ({event.capacity}).
        </p>
      )}

      {view.allocations.length > 0 && (
        <div className='space-y-2 border-t pt-4'>
          <h3 className='text-base font-semibold'>Allocations</h3>
          <ul className='divide-y'>
            {view.allocations.map((allocation) => (
              <li key={allocation.id} className='flex flex-wrap items-center gap-x-3 py-2'>
                <div className='min-w-0 flex-1 basis-56'>
                  <p className='font-semibold break-words'>{allocation.name}</p>
                  <p className='text-muted-foreground text-xs'>
                    {allocation.counting === 'PER_DAY' ? 'Per day' : 'Whole event'}
                    {allocation.isDefault && ' · Registrations without a ticket'}
                  </p>
                </div>
                <p className='text-sm tabular-nums'>
                  {usage(allocation.used, allocation.held, allocation.capacity)}
                  {allocation.counting === 'PER_DAY' &&
                    view.days.length > 1 &&
                    ' on the busiest day'}
                </p>
                {canConfigure && (
                  <div>
                    <button
                      type='button'
                      className={link}
                      onClick={() => setSheet({ kind: 'allocation', allocation })}
                    >
                      Edit
                    </button>
                    <button
                      type='button'
                      className={link + ' text-destructive'}
                      onClick={() => setRemoving(allocation)}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {dayLimits && (
        <div className='space-y-2 border-t pt-4'>
          <h3 className='text-base font-semibold'>By day</h3>
          <ul className='divide-y'>
            {view.days.map((row) => (
              <li key={row.day} className='flex flex-wrap justify-between gap-x-3 py-2 text-sm'>
                <span className='font-semibold'>{dayText(row.day)}</span>
                <span className='tabular-nums'>{usage(row.used, row.held, row.capacity)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {view.kept > 0 && (
        <div className='flex flex-wrap items-center justify-between gap-2 border-t pt-4'>
          <p className='text-sm'>
            {view.kept} cancelled {view.kept === 1 ? 'place is' : 'places are'} still held.
          </p>
          {canConfigure && (
            <Button variant='outline' disabled={busy} onClick={() => setReleasing(true)}>
              Release
            </Button>
          )}
        </div>
      )}
      {data.waitlist.length > 0 && (
        <div className='space-y-2 border-t pt-4'>
          <h3 className='text-base font-semibold'>Waitlist</h3>
          <ul className='divide-y text-sm'>
            {data.waitlist.map((row, index) => (
              <li key={row.id} className='flex flex-wrap items-center justify-between gap-2 py-2'>
                <div>
                  <p>
                    <span className='font-medium'>
                      {index + 1}. {row.ticketName}
                    </span>{' '}
                    · {row.state.toLowerCase()}
                  </p>
                  <p className='text-muted-foreground text-xs'>
                    Joined{' '}
                    <time dateTime={row.joinedAt}>{timeIn(event.timezone, row.joinedAt)}</time>
                  </p>
                </div>
                <div className='flex gap-2'>
                  {row.state === 'WAITING' && (
                    <Button
                      variant='outline'
                      disabled={busy}
                      onClick={() => {
                        setReason('');
                        setWaitlistAction({ row, action: 'offer' });
                      }}
                    >
                      Offer place
                    </Button>
                  )}
                  {['WAITING', 'OFFERED'].includes(row.state) && (
                    <Button
                      variant='ghost'
                      disabled={busy}
                      onClick={() => {
                        setReason('');
                        setWaitlistAction({ row, action: 'cancel' });
                      }}
                    >
                      Cancel entry
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.movements.length > 0 && (
        <MovementHistory
          // Starts again from the latest page whenever something new happens.
          key={data.movements[0].id}
          eventId={event.id}
          timezone={event.timezone}
          latest={data.movements}
        />
      )}
      {waitlistAction && (
        <ConfirmDialog
          title={
            waitlistAction.action === 'offer'
              ? 'Offer a waitlist place?'
              : 'Cancel this waitlist entry?'
          }
          confirmLabel={waitlistAction.action === 'offer' ? 'Offer place' : 'Cancel entry'}
          confirmDisabled={busy || !reason.trim()}
          onCancel={() => setWaitlistAction(null)}
          onConfirm={async () => {
            const { action, row } = waitlistAction;
            setWaitlistAction(null);
            await run(action + '-waitlist', {
              id: row.id,
              revision: row.revision,
              reason,
              requestId: crypto.randomUUID()
            });
          }}
        >
          {() => (
            <Field label='Reason'>
              <Input
                value={reason}
                maxLength={300}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          )}
        </ConfirmDialog>
      )}
      <ErrorText>{error}</ErrorText>

      {sheet?.kind === 'limits' && (
        <LimitsSheet
          eventId={event.id}
          total={event.capacity}
          view={view}
          onClose={() => setSheet(null)}
          onSaved={onChanged}
        />
      )}
      {sheet?.kind === 'allocation' && (
        <AllocationSheet
          eventId={event.id}
          allocation={sheet.allocation}
          onClose={() => setSheet(null)}
          onSaved={onChanged}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          description='Its ticket types and places stay, but no longer have places set aside.'
          confirmLabel='Remove allocation'
          confirmDisabled={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const target = removing;
            setRemoving(null);
            await run('remove-allocation', { id: target.id });
          }}
        />
      )}
      {releasing && (
        <ConfirmDialog
          title='Release cancelled places?'
          description='They go back on sale, with their ticket inventory.'
          confirmLabel='Release places'
          confirmDisabled={busy}
          onCancel={() => setReleasing(false)}
          onConfirm={async () => {
            setReleasing(false);
            await run('release-kept', {});
          }}
        />
      )}
    </section>
  );
}
