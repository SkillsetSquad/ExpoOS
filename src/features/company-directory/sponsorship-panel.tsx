'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { panelClass } from '@/features/workspace/components/form-styles';
import { Field } from '@/features/workspace/components/forms';
import { apiRequest } from '@/lib/api-client';
import { today } from '@/lib/calendar';
import { getSponsorship, listReceipts } from './api';
import type { EventLink, SponsorshipData, SponsorshipPayment } from './types';

const currencyOptions = Intl.supportedValuesOf('currency').map((code) => ({
  value: code,
  label: code
}));

export interface PendingPayment {
  eventId: string;
  body: {
    companyId: string;
    requestId: string;
    currency: string;
    amount: string;
    paidOn: string;
    reference: string;
    receiptId?: string;
  };
  status: 'sending' | 'uncertain' | 'rejected';
  error?: string;
}

interface Props {
  companyId: string;
  userId: string;
  companyArchived: boolean;
  events: EventLink[];
  pendingPayment: PendingPayment | null;
  setPendingPayment: Dispatch<SetStateAction<PendingPayment | null>>;
  paymentInFlightRef: RefObject<boolean>;
  /** Incremented by the parent each time a payment is confirmed. Triggers a panel refresh. */
  ledgerGen: number;
  /** Call when a payment is successfully recorded so other tabs can react. */
  onLedgerAdvance: () => void;
}

/** sessionStorage key scoped to the signed-in user and the specific company. */
function ssKey(userId: string, companyId: string) {
  return `pp:${userId}:${companyId}`;
}

export function SponsorshipPanel({
  companyId,
  userId,
  companyArchived,
  events,
  pendingPayment,
  setPendingPayment,
  paymentInFlightRef,
  ledgerGen,
  onLedgerAdvance
}: Props) {
  // null = loading; SponsorshipData = loaded
  const [data, setData] = useState<SponsorshipData | null>(null);
  const [loadedLedgerGen, setLoadedLedgerGen] = useState<number>();
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<PendingPayment | null>(null);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [reconciling, setReconciling] = useState(false);

  // Each full reload increments this ref so that an in-flight loadMore cannot
  // overwrite data fetched by a newer reload.
  const fetchGenRef = useRef(0);

  const key = ssKey(userId, companyId);

  const sponsorEvents = events.filter((e) => e.role === 'SPONSOR' || e.role === 'BOTH');

  // ── Restore pending payment from sessionStorage on mount (page refresh / tab switch) ──
  // Only restores when the parent state is null (no payment already in progress).
  // Always restores as 'uncertain' — never auto-resubmits.
  useEffect(() => {
    if (pendingPayment) return;
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PendingPayment;
      // Guard: discard snapshot that belongs to a different company.
      if (!parsed?.body || parsed.body.companyId !== companyId) {
        sessionStorage.removeItem(key);
        return;
      }
      setPendingPayment({ ...parsed, status: 'uncertain', error: undefined });
    } catch {
      // Ignore corrupt entries — they won't block the UI.
    }
    // Run only once on mount; eslint-disable-next-line is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Main data fetch: runs on mount, companyId change, and after each confirmed payment ──
  useEffect(() => {
    let cancelled = false;
    fetchGenRef.current += 1;
    const gen = fetchGenRef.current;
    getSponsorship(companyId)
      .then((r) => {
        if (!cancelled && fetchGenRef.current === gen) {
          setData(r);
          setLoadedLedgerGen(ledgerGen);
          setError('');
        }
      })
      .catch(() => {
        if (!cancelled && fetchGenRef.current === gen) {
          setError('Could not load sponsorship transactions.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, ledgerGen]);

  async function reload() {
    fetchGenRef.current += 1;
    const gen = fetchGenRef.current;
    try {
      const r = await getSponsorship(companyId);
      if (fetchGenRef.current === gen) {
        setData(r);
        setLoadedLedgerGen(ledgerGen);
        setError('');
      }
    } catch {
      if (fetchGenRef.current === gen) {
        setError('Could not load sponsorship transactions.');
      }
    }
  }

  async function loadMore(after: string) {
    setLoadingMore(true);
    // Capture gen: a concurrent reload must not be overwritten by this append.
    const gen = fetchGenRef.current;
    try {
      const r = await getSponsorship(companyId, after);
      setData((prev) => {
        if (fetchGenRef.current !== gen) return prev; // reload happened, discard
        return prev ? { ...r, items: [...prev.items, ...r.items] } : r;
      });
      if (fetchGenRef.current === gen) setError('');
    } catch {
      if (fetchGenRef.current === gen) setError('Could not load more sponsorship transactions.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function submitPending(payment: PendingPayment) {
    if (paymentInFlightRef.current) return;
    paymentInFlightRef.current = true;

    // ── #1: Persist to sessionStorage BEFORE the POST. ──
    // A write failure must block the submission with an actionable message.
    try {
      sessionStorage.setItem(key, JSON.stringify({ ...payment, status: 'uncertain' }));
    } catch {
      paymentInFlightRef.current = false;
      setPendingPayment({
        ...payment,
        status: 'rejected',
        error:
          'Could not save payment state to session storage. Check that your browser allows session storage (not in private mode with strict settings) and try again.'
      });
      return;
    }

    setPendingPayment({ ...payment, status: 'sending', error: undefined });
    try {
      const res = await apiRequest(`/events/${payment.eventId}/companies/record-payment`, {
        method: 'POST',
        body: JSON.stringify(payment.body)
      });
      if (!res.ok) {
        const result = await res.json();
        const message = (result as { error?: string }).error ?? 'Could not record payment.';
        // A first-attempt 4xx is a definite rejection — clear sessionStorage.
        if (res.status >= 400 && res.status < 500 && payment.status === 'sending') {
          sessionStorage.removeItem(key);
          setPendingPayment((current) =>
            current?.body.requestId === payment.body.requestId
              ? { ...current, status: 'rejected', error: message }
              : current
          );
          return;
        }
        throw new Error(message);
      }
      // ── Success: clear sessionStorage, advance ledger, let parent re-fetch ──
      sessionStorage.removeItem(key);
      setPendingPayment(null);
      setAddOpen(false);
      onLedgerAdvance();
    } catch (err) {
      // Network / 5xx — keep sessionStorage so the user can retry.
      setPendingPayment((current) =>
        current?.body.requestId === payment.body.requestId
          ? {
              ...current,
              status: 'uncertain',
              error: err instanceof Error ? err.message : 'Could not record payment.'
            }
          : current
      );
    } finally {
      paymentInFlightRef.current = false;
    }
  }

  if (data === null && !error && !pendingPayment)
    return <Skeleton className='h-32 w-full rounded-xl' />;
  if (data === null && !pendingPayment)
    return (
      <section className={panelClass}>
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
        <Button variant='outline' onClick={() => void reload()}>
          Retry
        </Button>
      </section>
    );

  return (
    <section className={panelClass + ' space-y-4'}>
      <div className='flex items-center justify-between'>
        <h2 className='text-base font-semibold'>Sponsorship</h2>
        {data &&
          loadedLedgerGen === ledgerGen &&
          !error &&
          !pendingPayment &&
          !addOpen &&
          !companyArchived &&
          sponsorEvents.length > 0 && (
            <Button
              onClick={() => {
                setDraft(null);
                setAddOpen(true);
              }}
            >
              <Icons.add aria-hidden />
              Record payment
            </Button>
          )}
      </div>

      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}{' '}
          <Button variant='ghost' onClick={() => void reload()}>
            Retry
          </Button>
        </p>
      )}

      {pendingPayment && (
        <div className='rounded-lg border p-3 space-y-2'>
          <p className='text-sm font-semibold'>
            {pendingPayment.status === 'rejected'
              ? 'Payment rejected'
              : 'Payment awaiting confirmation'}
          </p>
          <p className='text-sm'>
            {events.find((event) => event.event.id === pendingPayment.eventId)?.event.name ??
              'Event'}{' '}
            · {pendingPayment.body.currency} {pendingPayment.body.amount} ·{' '}
            {pendingPayment.body.paidOn}
            {pendingPayment.body.receiptId ? ' · Refund' : ' · Payment'}
            {pendingPayment.body.reference ? ' · ' + pendingPayment.body.reference : ''}
          </p>
          <p className='text-muted-foreground text-sm'>
            {pendingPayment.status === 'sending'
              ? 'Recording the transaction…'
              : pendingPayment.status === 'rejected'
                ? 'The payment was rejected. Edit the details and try again.'
                : 'Check the transaction history. Retry uses the same request so it will not create a duplicate.'}
          </p>
          {pendingPayment.error && (
            <p role='alert' className='text-destructive text-sm'>
              {pendingPayment.error}
            </p>
          )}
          {pendingPayment.status === 'rejected' && (
            <Button
              onClick={() => {
                // sessionStorage is already cleared on rejection; just reset state.
                setDraft(pendingPayment);
                setPendingPayment(null);
                setAddOpen(true);
              }}
            >
              Edit payment details
            </Button>
          )}
          {pendingPayment.status === 'uncertain' && (
            <div className='flex flex-wrap gap-2'>
              <Button onClick={() => void submitPending(pendingPayment)}>
                Retry same transaction
              </Button>
              <Button variant='outline' onClick={() => setReconciling(true)}>
                I have reconciled this
              </Button>
            </div>
          )}
        </div>
      )}

      {reconciling && (
        <ConfirmDialog
          title='Have you reconciled this payment?'
          description='Check the transaction history first. This allows a new transaction to be recorded.'
          confirmLabel='Yes, I have reconciled it'
          onConfirm={() => {
            setReconciling(false);
            sessionStorage.removeItem(key);
            setPendingPayment(null);
            setAddOpen(false);
            void reload();
          }}
          onCancel={() => setReconciling(false)}
        />
      )}

      {data && loadedLedgerGen !== ledgerGen && !error && (
        <p role='status' className='text-sm text-muted-foreground'>
          Refreshing sponsorship transactions…
        </p>
      )}

      {/* Lifetime totals by currency */}
      {!!data?.totals.length && (
        <div className='flex flex-wrap gap-3'>
          {data.totals.map((t) => (
            <div key={t.currency} className='rounded-lg border bg-muted px-3 py-2 min-w-[6rem]'>
              <p className='text-xs text-muted-foreground'>{t.currency} lifetime</p>
              <p className='text-lg font-bold tabular-nums'>{fmtAmount(t.currency, t.amount)}</p>
            </div>
          ))}
        </div>
      )}

      {addOpen && !pendingPayment && data && (
        <PaymentForm
          companyId={companyId}
          sponsorEvents={sponsorEvents}
          draft={draft}
          onSubmitPayment={(payment) => void submitPending(payment)}
          onCancel={() => setAddOpen(false)}
        />
      )}

      {data && data.items.length === 0 ? (
        <p className='text-muted-foreground text-sm py-4 text-center border border-dashed rounded-lg'>
          No sponsorship transactions yet.
        </p>
      ) : data ? (
        <div className='overflow-x-auto -mx-1'>
          <table className='w-full text-sm'>
            <thead>
              <tr className='border-b text-muted-foreground text-xs'>
                <th className='pb-1.5 text-left font-semibold pl-1'>Date</th>
                <th className='pb-1.5 text-left font-semibold pl-2'>Event</th>
                <th className='pb-1.5 text-right font-semibold'>Amount</th>
                <th className='pb-1.5 text-left font-semibold pl-4'>Reference</th>
                <th className='pb-1.5 text-left font-semibold pl-3'>Type</th>
              </tr>
            </thead>
            <tbody className='divide-y'>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <td className='py-2 pl-1 tabular-nums whitespace-nowrap'>{p.paidOn}</td>
                  <td className='py-2 pl-2 text-xs text-muted-foreground'>
                    {events.find((e) => e.event.id === p.eventId)?.event.name ?? '—'}
                  </td>
                  {/* amount is already negative for refunds — no extra sign needed */}
                  <td
                    className={[
                      'py-2 text-right tabular-nums font-medium',
                      p.receiptId ? 'text-destructive' : ''
                    ].join(' ')}
                  >
                    {fmtAmount(p.currency, p.amount)}
                  </td>
                  <td className='py-2 pl-4 text-xs text-muted-foreground'>{p.reference ?? '—'}</td>
                  <td className='py-2 pl-3 text-xs'>
                    {p.receiptId ? (
                      <span className='text-destructive font-medium'>Refund</span>
                    ) : (
                      'Payment'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {data?.nextCursor && (
        <Button
          variant='outline'
          disabled={loadingMore}
          onClick={() => void loadMore(data.nextCursor!)}
        >
          Load more
        </Button>
      )}
    </section>
  );
}

// ── Payment form ───────────────────────────────────────────────────────────

function PaymentForm({
  companyId,
  sponsorEvents,
  draft,
  onSubmitPayment,
  onCancel
}: {
  companyId: string;
  sponsorEvents: EventLink[];
  draft: PendingPayment | null;
  onSubmitPayment: (payment: PendingPayment) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [error, setError] = useState('');
  const [isRefund, setIsRefund] = useState(!!draft?.body.receiptId);

  // State whose initial value needs to be computed once — use lazy initializer to avoid
  // calling impure functions during render.
  const [paidOn, setPaidOn] = useState(() => draft?.body.paidOn ?? today());
  const [receiptId, setReceiptId] = useState(draft?.body.receiptId ?? '');

  // Track selected event and currency so we can derive the currency default
  // and filter receipts without calling any impure function during render.
  const [selectedEventId, setSelectedEventId] = useState(draft?.eventId ?? '');
  const [currency, setCurrency] = useState(draft?.body.currency ?? '');

  // When an event is selected, default currency to that event's currency.
  const selectedEvent = sponsorEvents.find((e) => e.event.id === selectedEventId);
  const effectiveCurrency = currency || selectedEvent?.event.currency || '';

  // ── Receipt pagination (#3) ──
  // Receipts are fetched lazily via GET when the refund toggle is on and both
  // event and currency are selected. Results are scoped to the selected event
  // and currency so they are automatically cleared when either changes.
  const [receiptPage, setReceiptPage] = useState<{
    scope: string;
    items: SponsorshipPayment[];
    nextCursor?: string;
    error?: string;
  }>();
  const [receiptGeneration, setReceiptGeneration] = useState(0);
  const [receiptLoadingScope, setReceiptLoadingScope] = useState('');
  const receiptScope =
    isRefund && selectedEventId && effectiveCurrency
      ? JSON.stringify([companyId, selectedEventId, effectiveCurrency, receiptGeneration])
      : '';
  const currentReceipts = receiptPage?.scope === receiptScope ? receiptPage : undefined;
  const receiptItems = currentReceipts?.items ?? [];
  const receiptCursor = currentReceipts?.nextCursor;
  const receiptError = currentReceipts?.error;
  const receiptLoading =
    Boolean(receiptScope && !currentReceipts) ||
    Boolean(receiptScope && receiptScope === receiptLoadingScope);

  useEffect(() => {
    if (!receiptScope) return;
    let cancelled = false;
    listReceipts(selectedEventId, companyId, effectiveCurrency)
      .then((page) => {
        if (!cancelled) setReceiptPage({ ...page, scope: receiptScope });
      })
      .catch(() => {
        if (!cancelled)
          setReceiptPage({
            scope: receiptScope,
            items: [],
            error: 'Could not load receipts for this event and currency.'
          });
      });
    return () => {
      cancelled = true;
    };
  }, [receiptScope, selectedEventId, effectiveCurrency, companyId]);

  async function loadMoreReceipts() {
    if (!receiptCursor || receiptLoading) return;
    setReceiptLoadingScope(receiptScope);
    try {
      const page = await listReceipts(selectedEventId, companyId, effectiveCurrency, receiptCursor);
      setReceiptPage((current) =>
        current?.scope === receiptScope
          ? { ...page, scope: receiptScope, items: [...current.items, ...page.items] }
          : current
      );
    } catch {
      setReceiptPage((current) =>
        current?.scope === receiptScope
          ? { ...current, error: 'Could not load more receipts.' }
          : current
      );
    } finally {
      setReceiptLoadingScope((scope) => (scope === receiptScope ? '' : scope));
    }
  }

  // The "previously selected receipt" fallback is only valid when the form is still
  // scoped to the same event and currency as the draft — otherwise the receiptId
  // belongs to an incompatible context and must not appear as a selectable option.
  const draftReceiptCompatible =
    !!draft?.body.receiptId &&
    selectedEventId === draft.eventId &&
    effectiveCurrency === draft.body.currency;

  const receiptOptions = [
    { value: '', label: 'Select receipt…' },
    ...(draftReceiptCompatible && !receiptItems.some((r) => r.id === draft!.body.receiptId)
      ? [{ value: draft!.body.receiptId!, label: 'Previously selected receipt' }]
      : []),
    ...receiptItems.map((r) => ({
      value: r.id,
      label: [r.paidOn, fmtAmount(r.currency, r.amount), r.reference].filter(Boolean).join(' · ')
    }))
  ];
  // A receipt chosen for another event or currency no longer counts.
  const chosenReceipt = receiptOptions.some((o) => o.value === receiptId) ? receiptId : '';

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const eventId = selectedEventId;
    const amount = ((data.get('amount') as string | null) ?? '').trim();
    const refundOf = isRefund ? chosenReceipt : '';
    if (!eventId || !effectiveCurrency || !amount || !paidOn || (isRefund && !refundOf)) {
      setError('Complete the event, currency, amount, date and receipt details.');
      return;
    }
    onSubmitPayment({
      eventId,
      status: 'sending',
      body: {
        companyId,
        requestId: crypto.randomUUID(),
        currency: effectiveCurrency,
        amount,
        paidOn,
        reference: (data.get('reference') as string | null) ?? '',
        ...(refundOf ? { receiptId: refundOf } : {})
      }
    });
  }

  return (
    <form onSubmit={submit} className='rounded-lg border bg-muted/30 p-3 space-y-3'>
      <div className='flex items-center justify-between'>
        <h3 className='text-sm font-semibold'>Record {isRefund ? 'refund' : 'payment'}</h3>
        <label className='flex items-center gap-1.5 text-sm cursor-pointer select-none pointer-coarse:min-h-11'>
          <input
            type='checkbox'
            checked={isRefund}
            onChange={(e) => {
              setIsRefund(e.target.checked);
              setReceiptGeneration((value) => value + 1);
            }}
            className='rounded'
          />
          Refund
        </label>
      </div>
      <div className='grid gap-2 sm:grid-cols-2'>
        <div className='sm:col-span-2 space-y-1'>
          <label htmlFor={uid + '-ev'} className='block text-sm font-medium'>
            Event *
          </label>
          <Select
            id={uid + '-ev'}
            value={selectedEventId}
            onValueChange={(next) => {
              if (next === selectedEventId) return;
              setSelectedEventId(next);
              // Reset currency when event changes so the new event's default takes over.
              setCurrency('');
              // Clear any previously selected receipt — it belongs to the old event.
              setReceiptId('');
              setReceiptGeneration((value) => value + 1);
            }}
            options={[
              { value: '', label: 'Select event…' },
              ...sponsorEvents.map((ev) => ({ value: ev.event.id, label: ev.event.name }))
            ]}
          />
        </div>
        <Field label='Currency *'>
          <SearchSelect
            searchLabel='Search currencies'
            placeholder='Select currency'
            options={currencyOptions}
            value={effectiveCurrency}
            onValueChange={(next) => {
              if (next === effectiveCurrency) return;
              setCurrency(next);
              // Clear any previously selected receipt — it belongs to the old currency.
              setReceiptId('');
              setReceiptGeneration((value) => value + 1);
            }}
          />
        </Field>
        <Field label='Amount *'>
          <Input
            name='amount'
            defaultValue={draft?.body.amount}
            required
            placeholder='0.000'
            pattern='^\d{1,15}(\.\d{1,3})?$'
            inputMode='decimal'
          />
        </Field>
        <Field label='Date *'>
          <DatePicker value={paidOn} onValueChange={setPaidOn} />
        </Field>
        <Field label='Reference'>
          <Input
            name='reference'
            defaultValue={draft?.body.reference}
            placeholder='Invoice / UTR / cheque'
            maxLength={200}
          />
        </Field>
        {isRefund && (
          <div className='sm:col-span-2 space-y-1'>
            <label htmlFor={uid + '-rcpt'} className='block text-sm font-medium'>
              Receipt to refund *
            </label>
            {receiptLoading ? (
              <p className='text-sm text-muted-foreground'>Loading receipts…</p>
            ) : receiptError ? (
              <div className='flex items-center gap-2'>
                <p role='alert' className='text-sm text-destructive'>
                  {receiptError}
                </p>
                <Button
                  type='button'
                  variant='ghost'
                  onClick={() => {
                    if (receiptCursor) void loadMoreReceipts();
                    else setReceiptGeneration((value) => value + 1);
                  }}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <>
                <Select
                  id={uid + '-rcpt'}
                  value={chosenReceipt}
                  onValueChange={setReceiptId}
                  options={receiptOptions}
                />
                {selectedEventId && effectiveCurrency && receiptItems.length === 0 && (
                  <p className='text-xs text-muted-foreground'>
                    No receipts for this event in {effectiveCurrency}.
                  </p>
                )}
                {receiptCursor && (
                  <Button
                    type='button'
                    variant='ghost'
                    disabled={receiptLoading}
                    onClick={() => void loadMoreReceipts()}
                  >
                    Load more receipts
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      <div className='flex gap-2'>
        <Button type='submit'>Record</Button>
        <Button type='button' variant='outline' onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Formats an exact decimal string from the backend for display.
 * The input is already the exact server decimal (e.g. "5000.000", "-1500.00").
 * Returned as-is to avoid Number conversion precision loss near supported maximums
 * and with lifetime totals.
 */
function fmtAmount(currency: string, amount: string): string {
  return currency + ' ' + amount;
}
