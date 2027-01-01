'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Field } from '@/features/workspace/components/forms';
import type { Offer } from '@/features/sponsorship/api';
import { apiClient } from '@/lib/api-client';
import type { Deal, Pipeline } from './api';
import { proposalTotal } from './values';

/** The package proposal on a deal: its terms, and the catalogue they are checked against. */
export function useProposal({
  eventId,
  pipeline,
  deal,
  onCurrency,
  onError
}: {
  eventId: string;
  pipeline: Pipeline;
  deal?: Deal;
  onCurrency: (currency: string) => void;
  onError: (message: string) => void;
}) {
  const captured = deal?.proposal;
  const [on, setOn] = useState(!!captured);
  const [packageId, setPackageId] = useState(captured?.packageId ?? '');
  const [revision, setRevision] = useState(captured?.revision ?? 0);
  const [units, setUnits] = useState(captured?.units ?? 1);
  const [unitPrice, setUnitPrice] = useState(captured?.unitPrice ?? '');
  const [startDate, setStartDate] = useState<string | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);

  useEffect(() => {
    apiClient<{ items: Offer[]; startDate: string | null }>(
      '/events/' + eventId + '/companies/packages'
    )
      .then((r) => {
        setStartDate(r.startDate);
        setOffers(
          r.items.filter(
            (o) => o.id === captured?.packageId || (!o.archived && o.currency === pipeline.currency)
          )
        );
      })
      .catch(() => onError('Unable to load packages.'));
  }, [eventId, pipeline.currency, captured?.packageId, onError]);

  const offer = offers.find((o) => o.id === packageId);
  const confirmed = !!captured?.assignmentId && !captured.assignmentCancelled;

  return {
    on,
    setOn,
    packageId,
    revision,
    units,
    setUnits,
    unitPrice,
    setUnitPrice,
    offers,
    startDate,
    offer,
    captured,
    confirmed,
    drift: on && !!offer && offer.revision !== revision,
    total: proposalTotal(unitPrice, units),
    pick(id: string) {
      const next = offers.find((o) => o.id === id);
      setPackageId(id);
      if (!next) return;
      setRevision(next.revision);
      setUnitPrice(next.price);
      onCurrency(next.currency);
    },
    refresh() {
      if (!offer) return;
      setRevision(offer.revision);
      onCurrency(offer.currency);
    }
  };
}

export function ProposalFields({
  proposal,
  currency,
  value,
  onValueChange
}: {
  proposal: ReturnType<typeof useProposal>;
  currency: string;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const { offer, captured, confirmed } = proposal;
  const options = proposal.offers.map((o) => ({ value: o.id, label: o.name }));
  // Until the catalogue arrives, name the captured package rather than showing its ID.
  if (captured && !proposal.offers.some((o) => o.id === captured.packageId))
    options.push({ value: captured.packageId, label: captured.name });

  return (
    <div className='rounded-xl border p-3'>
      <label className='flex min-h-11 items-center gap-2 text-sm font-medium text-primary'>
        <input
          type='checkbox'
          className='h-5 w-5'
          checked={proposal.on}
          disabled={confirmed}
          onChange={(e) => proposal.setOn(e.target.checked)}
        />
        Link a package proposal
      </label>

      {proposal.on ? (
        <div className='mt-3 flex flex-col gap-3'>
          <Field label='Package'>
            <Select
              options={options}
              value={proposal.packageId}
              onValueChange={proposal.pick}
              disabled={confirmed}
              aria-label='Package'
            />
          </Field>
          <div className='grid grid-cols-2 gap-3'>
            <Field label='Quantity'>
              <Input
                type='number'
                min={1}
                value={proposal.units}
                disabled={confirmed}
                onChange={(e) => proposal.setUnits(Number(e.target.value))}
              />
            </Field>
            <Field label='Unit price'>
              <Input
                inputMode='decimal'
                value={proposal.unitPrice}
                disabled={confirmed}
                onChange={(e) => proposal.setUnitPrice(e.target.value)}
              />
            </Field>
          </div>
          <p className='text-sm text-muted-foreground'>
            Total {currency} {proposal.total}
          </p>
          {captured && (
            <p className='text-sm text-muted-foreground'>
              Captured {currency} {captured.price} · rev {captured.revision}
            </p>
          )}
          {proposal.drift && !confirmed && offer && (
            <div className='rounded-xl border bg-primary/5 p-2 text-sm'>
              Catalogue price {offer.currency} {offer.price} · rev {offer.revision}.
              <Button
                type='button'
                variant='ghost'
                className='ml-2 h-11'
                disabled={offer.archived}
                onClick={proposal.refresh}
              >
                Refresh
              </Button>
            </div>
          )}
          {offer?.archived && !confirmed && (
            <p role='alert'>Archived package. Choose an available package before confirming.</p>
          )}
          {captured?.assignmentCancelled && (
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
          <Input
            inputMode='decimal'
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
          />
        </Field>
      )}
    </div>
  );
}
