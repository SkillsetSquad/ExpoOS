'use client';

import { useEffect, useState } from 'react';
import type { Deal } from '@/features/sales/api';
import type { Line, Offer } from '@/features/sponsorship/api';
import { apiClient } from '@/lib/api-client';
import { addDays } from './dates';

/** What a deal's package promises: the agreed lines once confirmed, else the catalogue's. */
export function DeliveryPreview({
  eventId,
  deal,
  offer,
  units,
  startDate
}: {
  eventId: string;
  deal?: Deal;
  offer?: Offer;
  units: number;
  startDate: string | null;
}) {
  const assignmentId = deal?.proposal?.assignmentCancelled ? null : deal?.proposal?.assignmentId;
  const [snapshot, setSnapshot] = useState<Line[]>();
  const [error, setError] = useState('');
  const companyId = deal?.companyId;

  useEffect(() => {
    if (!assignmentId || !companyId) return;
    let active = true;
    apiClient<{ items: { id: string; deliverables: Line[] }[] }>(
      '/events/' + eventId + '/companies/assignments?companyId=' + companyId
    )
      .then((r) => {
        if (active) setSnapshot(r.items.find((a) => a.id === assignmentId)?.deliverables ?? []);
      })
      .catch(() => {
        if (active) setError('Unable to load agreed deliverables.');
      });
    return () => {
      active = false;
    };
  }, [eventId, companyId, assignmentId]);

  if (error)
    return (
      <p role='alert' className='text-destructive text-sm'>
        {error}
      </p>
    );
  const lines = assignmentId
    ? (snapshot ?? [])
    : (offer?.deliverables ?? []).map((d) => ({ ...d, quantity: d.quantity * units }));
  if (!lines.length) return null;

  const due = (line: Line) =>
    line.deadline ??
    (line.deadlineOffsetDays != null && startDate
      ? addDays(startDate, line.deadlineOffsetDays).toISOString().slice(0, 10)
      : null);

  return (
    <div className='mt-3 flex flex-col gap-1'>
      <p className='text-muted-foreground text-sm font-medium'>
        Deliverables {assignmentId && <span className='text-success'>(Confirmed)</span>}
      </p>
      <div className='divide-y rounded-lg border'>
        {lines.map((line, i) => (
          <div
            key={i}
            className='flex min-h-11 flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm'
          >
            <span className='truncate font-medium'>{line.label}</span>
            <div className='text-muted-foreground flex flex-wrap items-center justify-end gap-3'>
              <span>
                {line.quantity} {line.unit}
              </span>
              {line.department && (
                <span className='bg-muted rounded px-1.5 py-0.5 text-xs'>{line.department}</span>
              )}
              {due(line) && <span>{due(line)}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
