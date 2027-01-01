'use client';
import { useState, type ReactNode } from 'react';
import { IconArrowUp, IconArrowDown, IconGripVertical, IconLock } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/features/workspace/components/forms';
import { panelClass } from '@/features/workspace/components/form-styles';
import { useSponsorship, type Offer, type Line, type Deal } from './api';

type Store = ReturnType<typeof useSponsorship>;
const moveRef = (row: Offer) => ({
  packageId: row.id,
  revision: row.revision,
  position: row.position
});
function amount(value: string) {
  const [whole, fraction] = value.split('.');
  return BigInt(whole).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
}

function ErrorMessage({ store, reset }: { store: Store; reset?: () => void }) {
  return store.error ? (
    <div role='alert' className='text-destructive text-sm'>
      {store.error}{' '}
      <Button
        type='button'
        variant='outline'
        onClick={() => {
          reset?.();
          store.reload();
        }}
      >
        Reload
      </Button>
    </div>
  ) : null;
}
function Ordered<T>({
  items,
  onMove,
  label,
  children,
  grid = false
}: {
  items: T[];
  onMove: (items: T[], from: number, to: number) => void;
  label: string;
  children: (item: T, index: number) => ReactNode;
  grid?: boolean;
}) {
  function move(from: number, to: number) {
    if (from === to || from < 0 || from >= items.length) return;
    const next = items.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    onMove(next, from, to);
  }
  return (
    <div className={grid ? 'grid gap-4 lg:grid-cols-2' : 'space-y-3'}>
      {items.map((item, i) => (
        <div
          key={i}
          className={grid ? panelClass + ' min-w-0' : 'flex flex-wrap items-end gap-2'}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const from = e.dataTransfer.getData('application/x-' + label);
            if (from) move(Number(from), i);
          }}
        >
          <div className='flex items-center gap-1'>
            <span
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-' + label, String(i))}
              className='text-muted-foreground cursor-grab p-2'
            >
              <IconGripVertical size={18} />
            </span>
            {[-1, 1].map((step) => (
              <Button
                key={step}
                type='button'
                variant='ghost'
                className='size-11'
                aria-label={'Move ' + label + ' ' + (i + 1) + (step === 1 ? ' down' : ' up')}
                disabled={i + step < 0 || i + step >= items.length}
                onClick={() => move(i, i + step)}
              >
                {step === 1 ? <IconArrowDown /> : <IconArrowUp />}
              </Button>
            ))}
          </div>
          {children(item, i)}
        </div>
      ))}
    </div>
  );
}
function Lines({
  label,
  items,
  change
}: {
  label: string;
  items: Line[];
  change: (items: Line[]) => void;
}) {
  const update = (i: number, patch: Partial<Line>) =>
    change(items.map((line, j) => (j === i ? { ...line, ...patch } : line)));
  return (
    <section className='space-y-2'>
      <h3 className='text-base font-semibold'>{label}s</h3>
      <Ordered items={items} onMove={change} label={label.toLowerCase()}>
        {(line, i) => (
          <>
            <div className='min-w-40 flex-1'>
              <Field label={label}>
                <Input
                  required
                  maxLength={160}
                  value={line.label}
                  onChange={(e) => update(i, { label: e.target.value })}
                />
              </Field>
            </div>
            <div className='w-24'>
              <Field label='Quantity'>
                <Input
                  type='number'
                  required
                  min={1}
                  max={1000000}
                  value={line.quantity || ''}
                  onChange={(e) => update(i, { quantity: Number(e.target.value) })}
                />
              </Field>
            </div>
            <div className='w-28'>
              <Field label='Unit'>
                <Input
                  maxLength={60}
                  value={line.unit}
                  onChange={(e) => update(i, { unit: e.target.value })}
                />
              </Field>
            </div>
            <Button
              type='button'
              variant='ghost'
              onClick={() => change(items.filter((_, j) => i !== j))}
            >
              Remove
            </Button>
          </>
        )}
      </Ordered>
      <Button
        type='button'
        variant='outline'
        onClick={() => change([...items, { label: '', quantity: 1, unit: '' }])}
      >
        Add {label.toLowerCase()}
      </Button>
    </section>
  );
}
function PackageEditor({
  offer,
  store,
  close
}: {
  offer: Offer | null;
  store: Store;
  close: () => void;
}) {
  const currency = store.data!.currency;
  const [benefits, setBenefits] = useState(offer?.benefits ?? []);
  const [deliverables, setDeliverables] = useState(offer?.deliverables ?? []);
  const [unlimited, setUnlimited] = useState(offer?.capacity === null);
  // A new package takes this as its ID, so saving again after a lost reply cannot add a second.
  const [requestId] = useState(() => crypto.randomUUID().replaceAll('-', ''));
  return (
    <form
      className={panelClass}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        void store.save(
          'save-package',
          {
            ...(offer ? { packageId: offer.id, revision: offer.revision } : { requestId }),
            name: form.get('name'),
            description: form.get('description'),
            price: form.get('price'),
            currency,
            capacity: unlimited ? null : Number(form.get('capacity')),
            benefits,
            deliverables
          },
          close
        );
      }}
    >
      <fieldset disabled={store.busy} className='space-y-4'>
        <div className='grid gap-3 sm:grid-cols-2'>
          <Field label='Package name'>
            <Input name='name' required maxLength={160} defaultValue={offer?.name} />
          </Field>
          <Field label={'Price (' + currency + ')'}>
            <Input
              name='price'
              required
              inputMode='decimal'
              pattern='[0-9]{1,15}([.][0-9]{1,3})?'
              title='Enter a non-negative price with up to 3 decimal places.'
              defaultValue={offer?.currency === currency ? offer.price : ''}
            />
          </Field>
          <Field label='Description'>
            <textarea
              name='description'
              className='w-full rounded-lg border p-3 text-sm'
              maxLength={4000}
              defaultValue={offer?.description}
            />
          </Field>
          <div>
            <Field label='Total availability'>
              <Input
                name='capacity'
                type='number'
                required
                min={Math.max(1, offer?.assigned ?? 0)}
                max={1000000}
                disabled={unlimited}
                defaultValue={offer?.capacity ?? 1}
              />
            </Field>
            <label className='flex min-h-11 items-center gap-2 text-sm'>
              <input
                type='checkbox'
                checked={unlimited}
                onChange={(e) => setUnlimited(e.target.checked)}
              />
              Unlimited
            </label>
          </div>
        </div>
        <Lines label='Benefit' items={benefits} change={setBenefits} />
        <Lines label='Deliverable' items={deliverables} change={setDeliverables} />
        <ErrorMessage store={store} />
        <div className='flex gap-2'>
          <Button type='submit'>Save package</Button>
          <Button type='button' variant='outline' onClick={close}>
            Cancel
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
function Summary({ terms }: { terms: Offer | Deal }) {
  return (
    <details className='text-sm'>
      <summary className='min-h-11 cursor-pointer py-3 font-medium'>
        {terms.benefits.length} {terms.benefits.length === 1 ? 'benefit' : 'benefits'} ·{' '}
        {terms.deliverables.length}{' '}
        {terms.deliverables.length === 1 ? 'deliverable' : 'deliverables'}
      </summary>
      {terms.description && (
        <p className='text-muted-foreground mb-2 whitespace-pre-wrap'>{terms.description}</p>
      )}
      {terms.benefits.map((l, i) => (
        <p key={i}>
          {l.label} · {l.quantity} {l.unit}
        </p>
      ))}
      {'capacity' in terms &&
        terms.deliverables.map((l, i) => (
          <p key={i}>
            Deliver · {l.label} · {l.quantity} {l.unit}
          </p>
        ))}
    </details>
  );
}
export function PackageCatalogue({
  eventId,
  currency,
  onEditingChange
}: {
  eventId: string;
  currency: string;
  onEditingChange: (editing: boolean) => void;
}) {
  const store = useSponsorship(eventId, undefined, currency);
  const [editing, edit] = useState<Offer | null>();
  const setEditing = (value: Offer | null | undefined) => {
    edit(value);
    onEditingChange(value !== undefined);
  };
  const [target, ask] = useState<Offer>();
  // The latest copy of the package being edited, so that Reload brings a stale editor up to date.
  const latest = editing && (store.data?.items.find((p) => p.id === editing.id) ?? editing);
  return (
    <section id='packages' className='mt-6 scroll-mt-24 space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 className='text-base font-semibold'>Sponsorship packages</h2>
        {store.data && editing === undefined && (
          <Button onClick={() => setEditing(null)}>Add package</Button>
        )}
      </div>
      {editing !== undefined ? (
        <PackageEditor
          key={latest?.revision ?? 'new'}
          offer={latest ?? null}
          close={() => setEditing(undefined)}
          store={store}
        />
      ) : (
        <>
          <ErrorMessage store={store} />
          {store.data && !store.data.items.length && (
            <p className='text-muted-foreground text-sm'>
              No sponsorship packages for this event yet.
            </p>
          )}
          <fieldset disabled={store.busy}>
            <Ordered
              grid
              label='package'
              items={store.data?.items ?? []}
              onMove={(_rows, from, to) => {
                const original = store.data!.items;
                void store.save('reorder-packages', {
                  source: moveRef(original[from]),
                  target: moveRef(original[to]),
                  catalogueVersion: store.data!.catalogueVersion
                });
              }}
            >
              {(p) => (
                <div className='space-y-2 break-words'>
                  <h3 className='text-base font-semibold'>
                    {p.name}{' '}
                    {p.archived && <span className='text-muted-foreground'>· Archived</span>}
                  </h3>
                  <div className='flex flex-wrap items-center gap-3 tabular-nums'>
                    <strong>
                      {p.currency} {amount(p.price)}
                    </strong>
                    <span className='bg-muted rounded-full px-3 py-1 text-sm'>
                      {p.capacity === null
                        ? 'Unlimited'
                        : p.remaining + ' of ' + p.capacity + ' remaining'}{' '}
                      · {p.assigned} assigned
                    </span>
                  </div>
                  <Summary terms={p} />
                  <Button variant='outline' onClick={() => setEditing(p)}>
                    Edit
                  </Button>{' '}
                  <Button variant='ghost' onClick={() => ask(p)}>
                    {p.archived ? 'Restore' : 'Archive'}
                  </Button>
                </div>
              )}
            </Ordered>
          </fieldset>
        </>
      )}
      {target && (
        <ConfirmDialog
          title={(target.archived ? 'Restore ' : 'Archive ') + target.name + '?'}
          description='Existing agreements will stay unchanged.'
          confirmLabel={target.archived ? 'Restore' : 'Archive'}
          onCancel={() => ask(undefined)}
          onConfirm={() => {
            ask(undefined);
            void store.save('archive-package', {
              packageId: target.id,
              revision: target.revision,
              archived: !target.archived
            });
          }}
        />
      )}
    </section>
  );
}

function Agreement({
  deal,
  store,
  isManager,
  archived
}: {
  deal: Deal;
  store: Store;
  isManager: boolean;
  archived: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const ref = { assignmentId: deal.id, revision: deal.revision };
  const update = (deliverableId: string, completed: number) =>
    void store.save('update-delivery', { ...ref, deliverableId, completed });
  return (
    <article className='space-y-2 rounded-lg border p-3 text-sm break-words'>
      <h3 className='text-base font-semibold'>
        {deal.name}
        {deal.archived ? ' · Archived' : ''}
        {deal.cancelledAt ? ' · Cancelled' : ''}
      </h3>
      <p>
        {deal.units} × {deal.currency} {amount(deal.unitPrice)}
        <strong className='mt-1 block tabular-nums'>
          Total · {deal.currency} {amount(deal.total)}
        </strong>
      </p>
      <p className='text-muted-foreground flex items-center gap-1'>
        <IconLock size={16} />
        Locked at assignment · {new Date(deal.confirmedAt).toLocaleDateString()}
      </p>
      <Summary terms={deal} />
      <fieldset disabled={archived || !!deal.cancelledAt} className='space-y-2'>
        {deal.deliverables.map((item) =>
          item.quantity === 1 ? (
            <label key={item.id} className='flex min-h-11 items-center gap-2'>
              <input
                type='checkbox'
                checked={item.completed === 1}
                onChange={(e) => update(item.id, Number(e.target.checked))}
              />
              {item.label} {item.unit}
            </label>
          ) : (
            <form
              key={item.id}
              className='flex flex-wrap items-end gap-2'
              onSubmit={(e) => {
                e.preventDefault();
                update(item.id, Number(new FormData(e.currentTarget).get('completed')));
              }}
            >
              <div className='min-w-0 flex-1'>
                <Field
                  label={
                    item.label + ' · ' + item.completed + ' of ' + item.quantity + ' ' + item.unit
                  }
                >
                  <Input
                    key={item.id + ':' + item.completed}
                    name='completed'
                    type='number'
                    min={0}
                    max={item.quantity}
                    defaultValue={item.completed}
                    required
                  />
                </Field>
              </div>
              <Button variant='outline' type='submit'>
                Update
              </Button>
            </form>
          )
        )}
      </fieldset>
      {!deal.cancelledAt && isManager && (
        <Button variant='destructive' onClick={() => setConfirm(true)}>
          Cancel assignment
        </Button>
      )}
      {confirm && (
        <ConfirmDialog
          title={'Cancel ' + deal.name + '?'}
          description='This releases the units and preserves all payments.'
          confirmLabel='Release units'
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void store.save('cancel-package', ref);
          }}
        />
      )}
    </article>
  );
}
type Assignment = {
  companyId: string;
  packageId: string;
  revision: number;
  units: number;
  unitPrice: string;
  requestId: string;
};

/**
 * The assignment still waiting for a reply, kept for the tab: closing the panel and assigning
 * again would send a new requestId and could assign the package twice.
 */
function useUnansweredAssignment(key: string) {
  const [pending, setPending] = useState<Assignment | undefined>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined;
    } catch {
      return undefined;
    }
  });
  function remember(next?: Assignment) {
    try {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      // Without storage the retry lasts only while the panel is open.
    }
    setPending(next);
  }
  return [pending, remember] as const;
}

export function CompanySponsorship({
  eventId,
  companyId,
  isManager,
  archived = false
}: {
  eventId: string;
  companyId: string;
  isManager: boolean;
  archived?: boolean;
}) {
  const store = useSponsorship(eventId, companyId);
  const [selected, select] = useState('');
  const [price, setPrice] = useState('');
  const [units, setUnits] = useState('1');
  const [pending, ask] = useState<{
    offer: Offer;
    units: string;
    price: string;
    requestId: string;
  }>();
  const [retry, setRetry] = useUnansweredAssignment(
    'sponsorship-assignment:' + eventId + ':' + companyId
  );
  const [reviewMessage, setReviewMessage] = useState('');
  const offers = store.data?.items.filter((p) => !p.archived) ?? [];
  const offer = offers.find((p) => p.id === selected);
  const reset = () => {
    select('');
    setPrice('');
    setUnits('1');
    setRetry(undefined);
  };
  return (
    <section className='space-y-3'>
      <h2 className='text-base font-semibold'>Sponsorship</h2>
      <ErrorMessage store={store} />
      {reviewMessage && (
        <p role='alert' className='text-destructive text-sm'>
          {reviewMessage}
        </p>
      )}
      {retry && !store.busy && (
        <p role='alert' className='text-destructive text-sm'>
          The last assignment got no reply. Retry it to make sure it was saved.
        </p>
      )}
      {retry && (
        <Button
          type='button'
          disabled={store.busy}
          onClick={() =>
            void store.save('assign-package', retry, reset, (status) => {
              // These say nothing was saved. Signing in again (401) must not drop the retry.
              if ([400, 404, 409].includes(status)) setRetry(undefined);
            })
          }
        >
          Retry assignment
        </Button>
      )}
      <fieldset className='min-w-0 space-y-3' disabled={store.busy || !!retry}>
        {isManager && !archived && offers.length > 0 && (
          <form
            className='space-y-3'
            onSubmit={(e) => {
              e.preventDefault();
              if (offer) {
                setReviewMessage('');
                ask({ offer, units, price, requestId: crypto.randomUUID() });
              }
            }}
          >
            <Select
              aria-label='Package'
              value={selected}
              options={[
                { value: '', label: 'Choose a package' },
                ...offers.map((p) => ({
                  value: p.id,
                  label:
                    p.name + ' · ' + (p.remaining === null ? 'Unlimited' : p.remaining + ' left'),
                  disabled: p.remaining === 0
                }))
              ]}
              onValueChange={(value) => {
                reset();
                select(value);
                setPrice(offers.find((p) => p.id === value)?.price ?? '');
              }}
            />
            {offer && (
              <>
                <Summary terms={offer} />
                <div className='grid grid-cols-2 gap-2'>
                  <Field label='Units'>
                    <Input
                      type='number'
                      min={1}
                      max={offer.remaining ?? 1000000}
                      value={units}
                      required
                      onChange={(e) => {
                        setUnits(e.target.value);
                      }}
                    />
                  </Field>
                  <Field label={'Unit price (' + offer.currency + ')'}>
                    <Input
                      value={price}
                      inputMode='decimal'
                      pattern='[0-9]{1,15}([.][0-9]{1,3})?'
                      title='Enter a non-negative price with up to 3 decimal places.'
                      required
                      onChange={(e) => {
                        setPrice(e.target.value);
                      }}
                    />
                  </Field>
                </div>
                <Button type='submit'>Assign package</Button>
                {pending && (
                  <ConfirmDialog
                    title={'Assign ' + pending.offer.name + '?'}
                    description={
                      pending.units +
                      ' × ' +
                      pending.offer.currency +
                      ' ' +
                      amount(pending.price) +
                      '. ' +
                      (pending.offer.remaining === null
                        ? 'Unlimited availability.'
                        : pending.offer.remaining +
                          ' of ' +
                          pending.offer.capacity +
                          ' remaining. ' +
                          (Number(pending.units) === pending.offer.remaining
                            ? 'This will fill the package.'
                            : ''))
                    }
                    confirmLabel='Confirm assignment'
                    onCancel={() => ask(undefined)}
                    onConfirm={() => {
                      ask(undefined);
                      if (!offer || offer.revision !== pending.offer.revision) {
                        setReviewMessage(
                          'The package changed. Review its terms and confirm again.'
                        );
                        return;
                      }
                      const payload = {
                        companyId,
                        packageId: pending.offer.id,
                        revision: pending.offer.revision,
                        units: Number(pending.units),
                        unitPrice: pending.price,
                        requestId: pending.requestId
                      };
                      setRetry(payload);
                      void store.save('assign-package', payload, reset, () => setRetry(undefined));
                    }}
                  />
                )}
              </>
            )}
          </form>
        )}
        {store.data && !store.data.deals.length && (
          <p className='text-muted-foreground text-sm'>No packages assigned.</p>
        )}
        {store.data?.deals.map((deal) => (
          <Agreement
            key={deal.id}
            deal={deal}
            store={store}
            isManager={isManager}
            archived={archived}
          />
        ))}
      </fieldset>
    </section>
  );
}
