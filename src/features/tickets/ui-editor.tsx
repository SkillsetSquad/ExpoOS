'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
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
import {
  ticketRequest,
  visibilityLabels,
  type Allocation,
  type Category,
  type TicketForm,
  type TicketRow
} from './api';
import {
  Checkbox,
  DateTimeField,
  ErrorText,
  controlOptions,
  message,
  pricingOptions,
  taxOptions,
  textareaClass
} from './ui-shared';

const currencies = Intl.supportedValuesOf('currency').map((value) => ({ value, label: value }));
const noCategory = '__none';
const noAllocation = '__none';
const visibilities: TicketForm['visibility'][] = [
  'PUBLIC',
  'HIDDEN',
  'INVITE_ONLY',
  'ACCESS_CODE',
  'INTERNAL'
];
const visibilityHints: Record<TicketForm['visibility'], string> = {
  PUBLIC: 'Listed on the public page for anyone.',
  HIDDEN: 'Not listed. Reachable only by its direct address.',
  INVITE_ONLY: 'Unlocked with a private invite link. Create links under Credentials.',
  ACCESS_CODE: 'Unlocked by typing an access code. Create codes under Credentials.',
  INTERNAL: 'Never shown publicly. Organizers issue it.'
};

function blank(currency: string): TicketForm {
  return {
    categoryId: null,
    allocationId: null,
    name: '',
    description: '',
    colour: '#0b686e',
    pricing: 'FREE',
    price: '0',
    currency,
    taxMode: 'NONE',
    taxLabel: '',
    taxRate: '0',
    inventory: 100,
    minPurchase: 1,
    maxPurchase: 10,
    maxPerAttendee: 1,
    salesStart: '',
    salesEnd: '',
    validFrom: '',
    validThrough: '',
    benefits: '',
    terms: '',
    cancellationPolicy: '',
    approvalRequired: false,
    transferEligible: false,
    waitlistEligible: false,
    visibility: 'PUBLIC',
    control: 'DRAFT'
  };
}

function NumberField({
  label,
  value,
  onChange,
  hint
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <Input
        type='number'
        inputMode='numeric'
        min={0}
        step={1}
        value={value}
        onChange={(event) => onChange(Math.max(0, Math.floor(Number(event.target.value) || 0)))}
      />
    </Field>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className='space-y-4 border-t pt-4'>
      <h3 className='text-base font-semibold'>{title}</h3>
      {children}
    </section>
  );
}

export function TicketEditor({
  eventId,
  timezone,
  currency,
  categories,
  allocations,
  ticket,
  onClose,
  onRefresh,
  onSaved
}: {
  eventId: string;
  timezone: string;
  currency: string;
  categories: Category[];
  allocations: Allocation[];
  ticket?: TicketRow;
  onClose: () => void;
  onRefresh: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<TicketForm>(() => ticket ?? blank(currency));
  const [editorTimezone] = useState(timezone);
  const [opened] = useState(() => JSON.stringify(form));
  const [discarding, setDiscarding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const set = <K extends keyof TicketForm>(key: K, value: TicketForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const paid = form.pricing === 'PAID';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) return setError('Give the ticket a name.');
    if (form.maxPurchase && form.minPurchase > form.maxPurchase)
      return setError('Minimum per order cannot exceed the maximum per order.');
    if (form.salesStart && form.salesEnd && form.salesEnd <= form.salesStart)
      return setError('Sales must end after they start.');
    if (form.validFrom && form.validThrough && form.validThrough < form.validFrom)
      return setError('Validity must end on or after its start.');
    setError('');
    setSaving(true);
    try {
      await ticketRequest(eventId, 'save', {
        ...form,
        timezone: editorTimezone,
        ...(!paid ? { price: '0', taxMode: 'NONE', taxLabel: '', taxRate: '0' } : {}),
        ...(ticket ? { id: ticket.id, revision: ticket.revision } : {}),
        requestId: requestId.current
      });
      onSaved();
    } catch (err) {
      setError(message(err, 'Could not save the ticket.'));
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (saving) return;
    if (JSON.stringify(form) === opened) onClose();
    else setDiscarding(true);
  }

  return (
    <Sheet open onOpenChange={(open) => !open && close()}>
      <SheetContent className='overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-xl'>
        <SheetHeader className='p-0'>
          <SheetTitle>{ticket ? 'Edit ticket' : 'New ticket'}</SheetTitle>
          <SheetDescription>
            {ticket && ticket.issued > 0
              ? `${ticket.issued} already issued. Changes apply to new sales.`
              : 'Set who can buy it, how many exist and when.'}
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className='mt-4 flex flex-col gap-4'>
          <Field label='Name'>
            <Input
              value={form.name}
              maxLength={120}
              onChange={(e) => set('name', e.target.value)}
            />
          </Field>
          <Field label='Category' hint='Optional. Categories group tickets on the public page.'>
            <Select
              options={[
                { value: noCategory, label: 'No category' },
                ...categories.map((c) => ({ value: c.id, label: c.name }))
              ]}
              value={form.categoryId ?? noCategory}
              onValueChange={(v) => set('categoryId', v === noCategory ? null : v)}
            />
          </Field>
          <Field label='Description'>
            <textarea
              rows={3}
              className={textareaClass}
              maxLength={2000}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </Field>
          <Field label='Colour' hint='Shown beside the ticket name. Pick any colour.'>
            <div className='flex items-center gap-2'>
              <input
                type='color'
                aria-label='Colour picker'
                value={/^#[0-9a-f]{6}$/i.test(form.colour) ? form.colour : '#0b686e'}
                onChange={(e) => set('colour', e.target.value)}
                className='border-input h-9 w-14 shrink-0 rounded-lg border bg-transparent p-1 pointer-coarse:h-11'
              />
              <Input
                aria-label='Colour hex value'
                value={form.colour}
                maxLength={7}
                className='font-mono'
                onChange={(e) => set('colour', e.target.value)}
              />
            </div>
          </Field>

          <Section title='Price'>
            <Field label='Pricing'>
              <Select
                options={pricingOptions}
                value={form.pricing}
                onValueChange={(v) => set('pricing', v as TicketForm['pricing'])}
              />
            </Field>
            {paid && (
              <>
                <div className='grid grid-cols-2 gap-3'>
                  <Field label='Price'>
                    <Input
                      inputMode='decimal'
                      value={form.price}
                      onChange={(e) => set('price', e.target.value)}
                    />
                  </Field>
                  <Field label='Currency'>
                    <SearchSelect
                      searchLabel='Search currencies'
                      options={currencies}
                      value={form.currency}
                      onValueChange={(v) => set('currency', v)}
                    />
                  </Field>
                </div>
                <Field label='Tax'>
                  <Select
                    options={taxOptions}
                    value={form.taxMode}
                    onValueChange={(v) => set('taxMode', v as TicketForm['taxMode'])}
                  />
                </Field>
                {form.taxMode !== 'NONE' && (
                  <div className='grid grid-cols-2 gap-3'>
                    <Field label='Tax label'>
                      <Input
                        value={form.taxLabel}
                        maxLength={30}
                        placeholder='VAT'
                        onChange={(e) => set('taxLabel', e.target.value)}
                      />
                    </Field>
                    <Field label='Tax rate (%)'>
                      <Input
                        inputMode='decimal'
                        value={form.taxRate}
                        onChange={(e) => set('taxRate', e.target.value)}
                      />
                    </Field>
                  </div>
                )}
              </>
            )}
          </Section>

          <Section title='Inventory and limits'>
            <p className='text-muted-foreground text-sm'>
              Order limits are for future purchase workflows. Staff can issue one active ticket per
              attendee.
            </p>
            <NumberField
              label='Tickets available'
              hint='Separate from the event capacity and the attendance goal.'
              value={form.inventory}
              onChange={(v) => set('inventory', v)}
            />
            {allocations.length > 0 && (
              <Field label='Allocation' hint='Which share of the venue these tickets use.'>
                <Select
                  options={[
                    { value: noAllocation, label: 'No allocation' },
                    ...allocations.map((row) => ({ value: row.id, label: row.name }))
                  ]}
                  value={form.allocationId ?? noAllocation}
                  onValueChange={(v) => set('allocationId', v === noAllocation ? null : v)}
                />
              </Field>
            )}
            <div className='grid grid-cols-3 gap-3'>
              <NumberField
                label='Min per order'
                value={form.minPurchase}
                onChange={(v) => set('minPurchase', v)}
              />
              <NumberField
                label='Max per order'
                value={form.maxPurchase}
                onChange={(v) => set('maxPurchase', v)}
              />
              <NumberField
                label='Max per attendee'
                value={form.maxPerAttendee}
                onChange={(v) => set('maxPerAttendee', v)}
              />
            </div>
          </Section>

          <Section title='Dates'>
            <DateTimeField
              label='Sales start'
              timezone={editorTimezone}
              value={form.salesStart}
              onChange={(v) => set('salesStart', v)}
              hint={`Optional. Event time zone: ${editorTimezone}`}
            />
            <DateTimeField
              label='Sales end'
              timezone={editorTimezone}
              value={form.salesEnd}
              onChange={(v) => set('salesEnd', v)}
              hint={`Optional. Event time zone: ${editorTimezone}`}
            />
            <Field label='Valid from' hint={`Optional. Event time zone: ${editorTimezone}`}>
              <DatePicker value={form.validFrom} onValueChange={(v) => set('validFrom', v)} />
            </Field>
            <Field label='Valid through' hint={`Optional. Event time zone: ${editorTimezone}`}>
              <DatePicker value={form.validThrough} onValueChange={(v) => set('validThrough', v)} />
            </Field>
          </Section>

          <Section title='Access'>
            <Field label='Visibility' hint={visibilityHints[form.visibility]}>
              <Select
                options={visibilities.map((v) => ({ value: v, label: visibilityLabels[v] }))}
                value={form.visibility}
                onValueChange={(v) => set('visibility', v as TicketForm['visibility'])}
              />
            </Field>
            <Field
              label='Sales control'
              hint='Draft tickets are never sold. Pause stops sales without losing settings.'
            >
              <Select
                options={controlOptions}
                value={form.control}
                onValueChange={(v) => set('control', v as TicketForm['control'])}
              />
            </Field>
            <Checkbox
              label='Requires approval'
              hint='Requests wait for an organizer to approve or decline.'
              checked={form.approvalRequired}
              onChange={(e) => set('approvalRequired', e.target.checked)}
            />
            <Checkbox
              label='Can be transferred'
              hint='For a future workflow; transfers are not yet available.'
              checked={form.transferEligible}
              onChange={(e) => set('transferEligible', e.target.checked)}
            />
            <Checkbox
              label='Waitlist when sold out'
              hint='For a future workflow; waitlisting is not yet available.'
              checked={form.waitlistEligible}
              onChange={(e) => set('waitlistEligible', e.target.checked)}
            />
          </Section>

          <Section title='Details shown to buyers'>
            <Field label='Benefits'>
              <textarea
                rows={3}
                className={textareaClass}
                maxLength={2000}
                value={form.benefits}
                onChange={(e) => set('benefits', e.target.value)}
              />
            </Field>
            <Field label='Terms'>
              <textarea
                rows={3}
                className={textareaClass}
                maxLength={4000}
                value={form.terms}
                onChange={(e) => set('terms', e.target.value)}
              />
            </Field>
            <Field label='Cancellation policy'>
              <textarea
                rows={3}
                className={textareaClass}
                maxLength={2000}
                value={form.cancellationPolicy}
                onChange={(e) => set('cancellationPolicy', e.target.value)}
              />
            </Field>
          </Section>

          <ErrorText>{error}</ErrorText>
          <div className='flex justify-end gap-2 pb-2'>
            <Button type='button' variant='outline' onClick={close}>
              Cancel
            </Button>
            <Button type='submit' disabled={saving}>
              {saving ? 'Saving…' : 'Save ticket'}
            </Button>
          </div>
        </form>
        {discarding && (
          <ConfirmDialog
            title='Discard your changes?'
            description='What you typed has not been saved.'
            confirmLabel='Discard changes'
            onCancel={() => setDiscarding(false)}
            onConfirm={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
