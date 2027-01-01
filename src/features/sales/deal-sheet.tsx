'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchSelect } from '@/components/ui/search-select';
import { DatePicker } from '@/components/ui/date-picker';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/features/workspace/components/forms';
import { useUnloadWarning } from '@/hooks/use-unload-warning';
import { sales, type Pipeline, type Deal, type Company, type Option } from './api';
import { CompanyPicker } from './company-picker';
import { DealActivity } from './deal-activity';
import { DeliveryPreview } from '@/features/deliverables/delivery-preview';
import { ProposalFields, useProposal } from './proposal';
import { eventLocal } from './values';

const option = ({ id, name }: Option) => ({ value: id, label: name });
const currencies = Intl.supportedValuesOf('currency').map((value) => ({ value, label: value }));

type Props = {
  eventId: string;
  pipeline: Pipeline;
  deal?: Deal;
  stageDialogs?: ReactNode;
  /** Why the last stage change failed. */
  moveError: string;
  onClose: () => void;
  onSaved: () => void;
  /** A write was refused, so the board may be out of date. */
  onStale: () => void;
  onMove: (deal: Deal, stageId: string) => void;
};

export function DealSheet({
  eventId,
  pipeline,
  deal,
  stageDialogs,
  moveError,
  onClose,
  onSaved,
  onStale,
  onMove
}: Props) {
  const isNew = !deal;
  const [tab, setTab] = useState<'edit' | 'activity'>('edit');
  const [requestId] = useState(() => crypto.randomUUID());

  const [company, setCompany] = useState<Company | null>(
    deal ? { id: deal.companyId, name: deal.companyName, websiteDomain: null } : null
  );
  // True once something is typed into the company search or its new-company form.
  const [companyTyped, setCompanyTyped] = useState(false);
  const [name, setName] = useState(deal?.name ?? '');
  const [contactId, setContactId] = useState(deal?.contactId ?? '');
  const [salespersonId, setSalespersonId] = useState(deal?.salespersonId ?? '');
  const [currency, setCurrency] = useState(deal?.currency ?? pipeline.currency);
  const [expectedClose, setExpectedClose] = useState(deal?.expectedClose ?? '');
  const [value, setValue] = useState(deal?.value ?? '');
  // Event-timezone local; server re-interprets in the event zone.
  const [editorTimezone] = useState(pipeline.timezone);
  const local = deal?.dueAt ? eventLocal(deal.dueAt, editorTimezone) : '';
  const [date, setDate] = useState(local.slice(0, 10));
  const [time, setTime] = useState(local.slice(11) || '09:00');
  const dueLocal = date ? date + 'T' + time : '';

  const [contactTouched, setContactTouched] = useState(false);
  const [scheduleTouched, setScheduleTouched] = useState(false);
  const [contacts, setContacts] = useState<Option[]>(() =>
    deal?.contactId && deal.contactName ? [{ id: deal.contactId, name: deal.contactName }] : []
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const errorBanner = useRef<HTMLParagraphElement>(null);

  const proposal = useProposal({
    eventId,
    pipeline,
    deal,
    onCurrency: setCurrency,
    onError: setError
  });

  const snapshot = JSON.stringify([
    name,
    contactId,
    salespersonId,
    currency,
    expectedClose,
    value,
    date,
    time,
    proposal.on,
    proposal.packageId,
    proposal.revision,
    proposal.units,
    proposal.unitPrice
  ]);
  const [initial] = useState(snapshot);
  const dirty = initial !== snapshot;
  const unsaved = dirty || (isNew && (!!company || companyTyped));
  useUnloadWarning(unsaved);

  useEffect(() => {
    if (!company) return;
    let active = true;
    sales<{ items: Option[] }>(eventId, 'contacts?companyId=' + company.id)
      .then((r) => {
        if (active) setContacts(r.items);
      })
      .catch(() => {
        if (active) setError('Unable to load contacts.');
      });
    return () => {
      active = false;
    };
  }, [eventId, company]);

  const shownError = error || moveError;
  // The buttons are at the bottom of a long sheet; bring the reason into view.
  useEffect(() => {
    if (shownError) errorBanner.current?.scrollIntoView({ block: 'nearest' });
  }, [shownError]);

  const reassigned = !!salespersonId && !pipeline.people.some((p) => p.id === salespersonId);

  function requestClose() {
    if (busy) return;
    if (unsaved) setDiscarding(true);
    else onClose();
  }

  async function write(action: () => Promise<unknown>, fallback: string) {
    setError(null);
    setBusy(true);
    try {
      await action();
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      onStale();
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (proposal.on && (!proposal.packageId || !proposal.unitPrice))
      return setError('Choose a package and enter its negotiated unit price.');
    if (!proposal.on && !value) return setError('Enter a deal value.');
    if (!company) return setError('Choose a company first.');
    void write(
      () =>
        sales(eventId, 'save', {
          id: deal?.id,
          revision: deal?.revision,
          requestId,
          name,
          companyId: company.id,
          contactId: !isNew && !contactTouched ? undefined : contactId || null,
          salespersonId: salespersonId || null,
          currency,
          value: proposal.on ? proposal.total : value,
          expectedClose: expectedClose || null,
          proposal: proposal.on
            ? {
                packageId: proposal.packageId,
                revision: proposal.revision,
                units: proposal.units,
                unitPrice: proposal.unitPrice
              }
            : null,
          dueLocal: !isNew && !scheduleTouched ? undefined : dueLocal || null,
          timezone: isNew || scheduleTouched ? editorTimezone : undefined
        }),
      'Unable to save.'
    );
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <SheetContent
        showCloseButton={false}
        className='data-[side=right]:w-full data-[side=right]:sm:max-w-md gap-0 overflow-y-auto bg-card'
      >
        <header className='flex items-center justify-between border-b p-4'>
          <SheetTitle className='text-lg font-semibold text-primary'>
            {deal ? deal.name : 'New deal'}
          </SheetTitle>
          <Button variant='ghost' className='h-11 w-11' aria-label='Close' onClick={requestClose}>
            ✕
          </Button>
        </header>

        {!isNew && (
          <nav className='flex gap-1 border-b p-2'>
            {(['edit', 'activity'] as const).map((t) => (
              <Button
                key={t}
                variant={tab === t ? 'default' : 'ghost'}
                aria-pressed={tab === t}
                className='h-11 flex-1 capitalize'
                onClick={() => setTab(t)}
              >
                {t}
              </Button>
            ))}
          </nav>
        )}

        {shownError && (
          <p
            ref={errorBanner}
            role='alert'
            className='mx-4 mt-3 rounded-xl border bg-destructive/10 p-3 text-sm'
          >
            {shownError}
          </p>
        )}

        {/* CompanyPicker carries its own form, so it sits outside ours. */}
        {isNew && (
          <div className='p-4 pb-0' onInput={() => setCompanyTyped(true)}>
            <CompanyPicker
              eventId={eventId}
              manager={pipeline.manager}
              company={company}
              onChange={(c) => {
                setCompany(c);
                setContacts([]);
                setContactId('');
              }}
            />
          </div>
        )}

        {(!deal || tab === 'edit') && (
          <form className='flex flex-col gap-4 p-4' onSubmit={save}>
            {deal && (
              <div className='rounded-xl border p-3'>
                <Field label='Stage'>
                  <Select
                    options={pipeline.stages.map(option)}
                    value={deal.stageId}
                    onValueChange={(stageId) => {
                      if (dirty) setError('Save your edits before moving this deal.');
                      else onMove(deal, stageId);
                    }}
                    aria-label='Stage'
                  />
                </Field>
                {deal.closedAt && (
                  <p className='mt-2 text-sm text-muted-foreground'>
                    Closed {eventLocal(deal.closedAt, pipeline.timezone).slice(0, 10)}
                    {deal.lostReason ? ` — ${deal.lostReason}` : ''}
                  </p>
                )}
              </div>
            )}

            <Field label='Deal name'>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>

            {!isNew && (
              <Field label='Company'>
                <Input value={company?.name ?? ''} disabled />
              </Field>
            )}

            <Field label='Contact'>
              <Select
                options={[{ value: '', label: 'No contact' }, ...contacts.map(option)]}
                value={contactId}
                onValueChange={(v) => {
                  setContactTouched(true);
                  setContactId(v);
                }}
                disabled={!company}
                aria-label='Contact'
              />
            </Field>

            <Field label='Salesperson'>
              <SearchSelect
                options={[{ value: '', label: 'Unassigned' }, ...pipeline.people.map(option)]}
                value={salespersonId}
                onValueChange={setSalespersonId}
                searchLabel='Search people'
                placeholder='Unassigned'
                selectedLabel={deal?.salespersonName ?? undefined}
              />
              {reassigned && (
                <p className='mt-1 text-sm text-muted-foreground'>
                  Sales access revoked. Choose a new salesperson.
                </p>
              )}
            </Field>

            <div className='grid grid-cols-2 gap-3'>
              <Field label='Currency'>
                <SearchSelect
                  options={currencies}
                  searchLabel='Search currencies'
                  disabled={proposal.on}
                  value={currency}
                  onValueChange={setCurrency}
                />
              </Field>
              <Field label='Expected close'>
                <DatePicker value={expectedClose} onValueChange={setExpectedClose} />
              </Field>
            </div>

            <ProposalFields
              proposal={proposal}
              currency={currency}
              value={value}
              onValueChange={setValue}
            />

            {proposal.on && (
              <DeliveryPreview
                startDate={proposal.startDate}
                eventId={eventId}
                deal={deal ?? undefined}
                offer={proposal.offer}
                units={proposal.units}
              />
            )}
            {!deal?.closedAt && (
              <div className='rounded-xl border p-3'>
                <Field label='Reminder'>
                  <DatePicker
                    value={date}
                    onValueChange={(v) => {
                      setScheduleTouched(true);
                      setDate(v);
                    }}
                  />
                </Field>
                <Field label='Time'>
                  <Input
                    type='time'
                    value={time}
                    required={!!date}
                    onChange={(e) => {
                      setScheduleTouched(true);
                      setTime(e.target.value);
                    }}
                  />
                </Field>
                <p className='mt-1 text-sm text-muted-foreground'>Event time · {editorTimezone}</p>
                {dueLocal && (
                  <Button
                    type='button'
                    variant='ghost'
                    className='mt-2 h-11'
                    onClick={() => {
                      setScheduleTouched(true);
                      setDate('');
                    }}
                  >
                    Complete & clear
                  </Button>
                )}
              </div>
            )}

            <div className='flex gap-2'>
              <Button type='submit' className='h-11 flex-1' disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
              {pipeline.manager &&
                deal?.proposal &&
                !deal.lostReason &&
                !proposal.confirmed &&
                !deal.proposal.assignmentCancelled && (
                  <Button
                    type='button'
                    variant='outline'
                    className='h-11'
                    // Confirming acts on what is saved, so unsaved edits would be dropped.
                    disabled={
                      busy || dirty || proposal.drift || !proposal.offer || proposal.offer.archived
                    }
                    onClick={() => setConfirming(true)}
                  >
                    Confirm
                  </Button>
                )}
            </div>
          </form>
        )}

        {deal && tab === 'activity' && (
          <DealActivity
            eventId={eventId}
            deal={deal}
            timezone={pipeline.timezone}
            onError={setError}
          />
        )}

        {confirming && deal && (
          <ConfirmDialog
            title='Confirm as agreement?'
            description='This reserves the saved package quantity at the negotiated price. Payments remain separate.'
            confirmLabel='Confirm'
            onConfirm={() => {
              setConfirming(false);
              void write(
                () => sales(eventId, 'confirm', { id: deal.id, revision: deal.revision }),
                'Unable to confirm.'
              );
            }}
            onCancel={() => setConfirming(false)}
          />
        )}
        {discarding && (
          <ConfirmDialog
            title='Discard unsaved changes?'
            description='What you entered in this deal has not been saved.'
            confirmLabel='Discard changes'
            onConfirm={onClose}
            onCancel={() => setDiscarding(false)}
          />
        )}
        {stageDialogs}
      </SheetContent>
    </Sheet>
  );
}
