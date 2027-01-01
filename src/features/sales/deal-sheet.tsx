'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchSelect } from '@/components/ui/search-select';
import { DatePicker } from '@/components/ui/date-picker';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/features/workspace/components/forms';
import { CompanyPicker } from './company-picker';
import { sales, type Pipeline, type Deal, type Details, type Company, type Option } from './api';

import type { Offer } from '@/features/sponsorship/api';
import { apiClient } from '@/lib/api-client';
import { eventLocal, proposalTotal as total } from './values';
const option = ({ id, name }: Option) => ({ value: id, label: name });
const currencies = Intl.supportedValuesOf('currency').map((value) => ({ value, label: value }));

type Channel = 'NOTE' | 'EMAIL' | 'CALL' | 'WHATSAPP' | 'MEETING' | 'OTHER';

type Props = {
  eventId: string;
  pipeline: Pipeline;
  deal?: Deal;
  stageDialogs?: ReactNode;
  onClose: () => void;
  onSaved: () => void;
  onMove: (deal: Deal, stageId: string) => void;
};

const CHANNELS: Option[] = [
  { id: 'NOTE', name: 'Note' },
  { id: 'EMAIL', name: 'Email' },
  { id: 'CALL', name: 'Call' },
  { id: 'WHATSAPP', name: 'WhatsApp' },
  { id: 'MEETING', name: 'Meeting' },
  { id: 'OTHER', name: 'Other' }
];

export function DealSheet({
  eventId,
  pipeline,
  deal,
  stageDialogs,
  onClose,
  onSaved,
  onMove
}: Props) {
  const isNew = !deal;
  const [tab, setTab] = useState<'edit' | 'activity'>('edit');
  const [requestId] = useState(() => crypto.randomUUID());

  const [company, setCompany] = useState<Company | null>(
    deal ? { id: deal.companyId, name: deal.companyName, websiteDomain: null } : null
  );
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

  const confirmed = !!deal?.proposal?.assignmentId && !deal.proposal.assignmentCancelled;
  const [proposalOn, setProposalOn] = useState(!!deal?.proposal);
  const [packageId, setPackageId] = useState(deal?.proposal?.packageId ?? '');
  const [packageRevision, setPackageRevision] = useState(deal?.proposal?.revision ?? 0);
  const [units, setUnits] = useState(deal?.proposal?.units ?? 1);
  const [unitPrice, setUnitPrice] = useState(deal?.proposal?.unitPrice ?? '');

  const [contactTouched, setContactTouched] = useState(false);
  const [scheduleTouched, setScheduleTouched] = useState(false);
  const [noteBusy, setNoteBusy] = useState(false);
  const notePending = useRef<{ key: string; id: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [initial] = useState(() =>
    JSON.stringify([
      name,
      contactId,
      salespersonId,
      currency,
      expectedClose,
      value,
      date,
      time,
      proposalOn,
      packageId,
      packageRevision,
      units,
      unitPrice
    ])
  );
  const dirty =
    initial !==
    JSON.stringify([
      name,
      contactId,
      salespersonId,
      currency,
      expectedClose,
      value,
      date,
      time,
      proposalOn,
      packageId,
      packageRevision,
      units,
      unitPrice
    ]);
  const [contacts, setContacts] = useState<Option[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [details, setDetails] = useState<Details | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    apiClient<{ items: Offer[] }>('/events/' + eventId + '/companies/packages')
      .then((r) =>
        setOffers(
          r.items.filter(
            (o) =>
              o.id === deal?.proposal?.packageId ||
              (!o.archived && o.currency === pipeline.currency)
          )
        )
      )
      .catch(() => setError('Unable to load packages.'));
  }, [eventId, pipeline.currency, deal?.proposal?.packageId]);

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

  useEffect(() => {
    if (!deal) return;
    sales<Details>(eventId, 'details?id=' + deal.id)
      .then(setDetails)
      .catch(() => setError('Unable to load activity.'));
  }, [eventId, deal]);

  const offer = useMemo(() => offers.find((o) => o.id === packageId), [offers, packageId]);
  const drift = proposalOn && offer && offer.revision !== packageRevision;
  const reassigned = !!salespersonId && !pipeline.people.some((p) => p.id === salespersonId);

  function pickPackage(id: string) {
    const o = offers.find((x) => x.id === id);
    setPackageId(id);
    if (o) {
      setPackageRevision(o.revision);
      setUnitPrice(o.price);
      setCurrency(o.currency);
    }
  }

  function refreshRevision() {
    if (!offer) return;
    setPackageRevision(offer.revision);
    setCurrency(offer.currency);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (proposalOn && (!packageId || !unitPrice))
      return setError('Choose a package and enter its negotiated unit price.');
    if (!proposalOn && !value) return setError('Enter a deal value.');
    if (!company) return setError('Choose a company first.');
    setError(null);
    setBusy(true);
    try {
      await sales(eventId, 'save', {
        id: deal?.id,
        revision: deal?.revision,
        requestId,
        name,
        companyId: company.id,
        contactId: !isNew && !contactTouched ? undefined : contactId || null,
        salespersonId: salespersonId || null,
        currency,
        value: proposalOn ? total(unitPrice, units) : value,
        expectedClose: expectedClose || null,
        proposal: proposalOn ? { packageId, revision: packageRevision, units, unitPrice } : null,
        dueLocal: !isNew && !scheduleTouched ? undefined : dueLocal || null,
        timezone: isNew || scheduleTouched ? editorTimezone : undefined
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setBusy(false);
    }
  }

  async function runConfirm() {
    if (!deal) return;
    setConfirming(false);
    try {
      await sales(eventId, 'confirm', { id: deal.id, revision: deal.revision });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm.');
    }
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!deal) return;
    const form = e.currentTarget as HTMLFormElement;
    const channel = (form.elements.namedItem('channel') as HTMLInputElement).value as Channel;
    const summary = (form.elements.namedItem('summary') as HTMLTextAreaElement).value.trim();
    if (!summary) return;
    if (noteBusy) return;
    const key = JSON.stringify([channel, summary]);
    if (notePending.current?.key !== key) notePending.current = { key, id: crypto.randomUUID() };
    setNoteBusy(true);
    try {
      await sales(eventId, 'note', {
        id: deal.id,
        requestId: notePending.current.id,
        channel,
        summary
      });
      notePending.current = null;
      form.reset();
    } finally {
      setNoteBusy(false);
    }
    sales<Details>(eventId, 'details?id=' + deal.id)
      .then(setDetails)
      .catch(() => setError('Unable to load activity.'));
  }

  async function upload(file: File) {
    if (!deal) return;
    const okType = ['application/pdf', 'image/png', 'image/jpeg'].includes(file.type);
    if (!okType || file.size > 5 * 1024 * 1024) {
      return setError('Attach a PDF, PNG or JPEG up to 5MB.');
    }
    const fd = new FormData();
    fd.set('id', deal.id);
    fd.set('requestId', crypto.randomUUID());
    fd.set('file', file);
    await sales(eventId, 'upload', fd);
    sales<Details>(eventId, 'details?id=' + deal.id)
      .then(setDetails)
      .catch(() => setError('Unable to load activity.'));
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        showCloseButton={false}
        className='data-[side=right]:w-full data-[side=right]:sm:max-w-md gap-0 overflow-y-auto bg-card'
      >
        <header className='flex items-center justify-between border-b p-4'>
          <SheetTitle className='text-lg font-semibold text-primary'>
            {isNew ? 'New deal' : deal!.name}
          </SheetTitle>
          <Button variant='ghost' className='h-11 w-11' aria-label='Close' onClick={onClose}>
            ✕
          </Button>
        </header>

        {!isNew && (
          <nav className='flex gap-1 border-b p-2'>
            {(['edit', 'activity'] as const).map((t) => (
              <Button
                key={t}
                variant={tab === t ? 'default' : 'ghost'}
                className='h-11 flex-1 capitalize'
                onClick={() => setTab(t)}
              >
                {t}
              </Button>
            ))}
          </nav>
        )}

        {error && (
          <p role='alert' className='mx-4 mt-3 rounded-xl border bg-destructive/10 p-3 text-sm'>
            {error}
          </p>
        )}

        {/* CompanyPicker carries its own form, so it sits outside ours. */}
        {isNew && (
          <div className='p-4 pb-0'>
            <div>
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
          </div>
        )}

        {(isNew || tab === 'edit') && (
          <form className='flex flex-col gap-4 p-4' onSubmit={save}>
            {!isNew && (
              <div className='rounded-xl border p-3'>
                <Field label='Stage'>
                  <Select
                    options={pipeline.stages.map(option)}
                    value={deal!.stageId}
                    onValueChange={(s) => {
                      if (dirty) setError('Save your edits before moving this deal.');
                      else onMove(deal!, s);
                    }}
                    aria-label='Stage'
                  />
                </Field>
                {deal!.closedAt && (
                  <p className='mt-2 text-sm text-muted-foreground'>
                    Closed {eventLocal(deal!.closedAt, pipeline.timezone).slice(0, 10)}
                    {deal!.lostReason ? ` — ${deal!.lostReason}` : ''}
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
                  disabled={proposalOn}
                  value={currency}
                  onValueChange={setCurrency}
                />
              </Field>
              <Field label='Expected close'>
                <DatePicker value={expectedClose} onValueChange={setExpectedClose} />
              </Field>
            </div>

            <div className='rounded-xl border p-3'>
              <label className='flex items-center gap-2 text-sm font-medium text-primary'>
                <input
                  type='checkbox'
                  className='h-5 w-5'
                  checked={proposalOn}
                  disabled={confirmed}
                  onChange={(e) => setProposalOn(e.target.checked)}
                />
                Link a package proposal
              </label>

              {proposalOn ? (
                <div className='mt-3 flex flex-col gap-3'>
                  <Field label='Package'>
                    <Select
                      options={offers.map((o) => ({ value: o.id, label: o.name }))}
                      value={packageId}
                      onValueChange={pickPackage}
                      disabled={confirmed}
                      aria-label='Package'
                    />
                  </Field>
                  <div className='grid grid-cols-2 gap-3'>
                    <Field label='Quantity'>
                      <Input
                        type='number'
                        min={1}
                        value={units}
                        disabled={confirmed}
                        onChange={(e) => setUnits(Number(e.target.value))}
                      />
                    </Field>
                    <Field label='Unit price'>
                      <Input
                        value={unitPrice}
                        disabled={confirmed}
                        onChange={(e) => setUnitPrice(e.target.value)}
                      />
                    </Field>
                  </div>
                  <p className='text-sm text-muted-foreground'>
                    Total {currency} {total(unitPrice, units)}
                  </p>
                  {deal?.proposal && (
                    <p className='text-sm text-muted-foreground'>
                      Captured {currency} {deal.proposal.price} · rev {deal.proposal.revision}
                    </p>
                  )}
                  {drift && !confirmed && (
                    <div className='rounded-xl border bg-primary/5 p-2 text-sm'>
                      Catalogue price {offer!.currency} {offer!.price} · rev {offer!.revision}.
                      <Button
                        type='button'
                        variant='ghost'
                        className='ml-2 h-11'
                        disabled={offer?.archived}
                        onClick={refreshRevision}
                      >
                        Refresh
                      </Button>
                    </div>
                  )}
                  {offer?.archived && !confirmed && (
                    <p role='alert'>
                      Archived package. Choose an available package before confirming.
                    </p>
                  )}
                  {deal?.proposal?.assignmentCancelled && (
                    <p className='text-sm text-muted-foreground'>
                      Agreement cancelled. Save the proposal before confirming again.
                    </p>
                  )}
                  {confirmed && (
                    <p className='text-sm text-muted-foreground'>Confirmed proposal is locked.</p>
                  )}
                </div>
              ) : (
                <Field label='Deal value'>
                  <Input value={value} onChange={(e) => setValue(e.target.value)} />
                </Field>
              )}
            </div>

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
              {!isNew &&
                pipeline.manager &&
                !deal?.lostReason &&
                !confirmed &&
                !deal?.proposal?.assignmentCancelled &&
                deal?.proposal && (
                  <Button
                    type='button'
                    variant='outline'
                    className='h-11'
                    disabled={
                      !!drift ||
                      !proposalOn ||
                      packageId !== deal.proposal.packageId ||
                      packageRevision !== deal.proposal.revision ||
                      units !== deal.proposal.units ||
                      unitPrice !== deal.proposal.unitPrice ||
                      !offer ||
                      offer.archived
                    }
                    onClick={() => setConfirming(true)}
                  >
                    Confirm
                  </Button>
                )}
            </div>
          </form>
        )}

        {!isNew && tab === 'activity' && (
          <div className='flex flex-col gap-4 p-4'>
            <form
              onSubmit={(e) => void addNote(e).catch((e) => setError(e.message))}
              className='flex flex-col gap-2 rounded-xl border p-3'
            >
              <Select
                options={CHANNELS.map(option)}
                name='channel'
                defaultValue='NOTE'
                aria-label='Channel'
              />
              <textarea
                name='summary'
                rows={3}
                className='w-full rounded-xl border bg-card p-2 text-sm'
                placeholder='Log an interaction…'
              />
              <Button type='submit' className='h-11' disabled={noteBusy}>
                Add
              </Button>
            </form>

            <Button type='button' variant='outline' onClick={() => fileInput.current?.click()}>
              Attach PDF / PNG / JPEG
            </Button>
            <input
              ref={fileInput}
              type='file'
              accept='application/pdf,image/png,image/jpeg'
              className='hidden'
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void upload(file).catch((err) => setError(err.message));
              }}
            />

            {details?.attachments.length ? (
              <ul className='flex flex-col gap-1'>
                {details.attachments.map((a) => (
                  <li key={a.id}>
                    <a
                      className='text-sm text-primary underline'
                      href={`/api/events/${eventId}/sales/download?id=${a.id}`}
                    >
                      {a.name}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}

            <ol className='flex flex-col gap-3'>
              {(details?.activity ?? []).map((a) => (
                <li key={a.id} className='rounded-xl border p-3'>
                  <div className='flex justify-between text-xs text-muted-foreground'>
                    <span>{a.author}</span>
                    <span>{eventLocal(a.at, pipeline.timezone).replace('T', ' ')}</span>
                  </div>
                  <p className='mt-1 text-sm text-primary'>{a.text}</p>
                </li>
              ))}
            </ol>
          </div>
        )}

        {confirming && (
          <ConfirmDialog
            title='Confirm as agreement?'
            description='This reserves the saved package quantity at the negotiated price. Payments remain separate.'
            confirmLabel='Confirm'
            onConfirm={runConfirm}
            onCancel={() => setConfirming(false)}
          />
        )}
        {stageDialogs}
      </SheetContent>
    </Sheet>
  );
}
