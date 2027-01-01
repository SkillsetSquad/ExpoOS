'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient, ApiError } from '@/lib/api-client';
import { departmentOf, DeliveryFilters, matches, noFilters } from './delivery-filters';
import { DeliveryRow, type Data, type Item } from './delivery-row';

type Props = { eventId: string; companyId?: string; initial?: Data };

export function DeliverablesBoard(props: Props) {
  return <Board key={JSON.stringify([props.eventId, props.companyId])} {...props} />;
}

function Board({ eventId, companyId, initial }: Props) {
  const [data, setData] = useState<Data | null>(initial ?? null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!initial);
  const [filters, setFilters] = useState(noFilters);
  // Held here so a row stays open when saving moves it to another department.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const version = useRef(0);
  const load = useCallback(() => {
    const request = ++version.current;
    return apiClient<Data>(
      '/events/' +
        eventId +
        '/deliverables' +
        (companyId ? '?companyId=' + encodeURIComponent(companyId) : '')
    )
      .then((result) => {
        if (request !== version.current) return;
        setData(result);
        setError('');
      })
      .catch((e: unknown) => {
        if (request !== version.current) return;
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) setData(null);
        setError(e instanceof Error ? e.message : 'Unable to load deliverables.');
      })
      .finally(() => setLoading(false));
  }, [eventId, companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const alert = error && (
    <p role='alert' className='text-destructive text-sm'>
      {error}
    </p>
  );
  if (!data) {
    if (loading)
      return <div className='text-muted-foreground p-6 text-sm'>Loading deliverables…</div>;
    return (
      <div className='p-6'>
        {alert}
        <Button variant='ghost' onClick={load}>
          Retry
        </Button>
      </div>
    );
  }

  const shown = data.items.filter((item) => matches(item, filters));
  const departments = new Map<string, Item[]>();
  for (const item of shown) {
    const name = departmentOf(item);
    departments.set(name, [...(departments.get(name) ?? []), item]);
  }
  const toggle = (id: string) =>
    setOpened((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className='space-y-4'>
      {alert}
      <DeliveryFilters
        items={data.items}
        filters={filters}
        onChange={(patch) => setFilters((previous) => ({ ...previous, ...patch }))}
        onRefresh={load}
        showSponsor={!companyId}
      />

      {shown.length === 0 && (
        <p className='text-muted-foreground py-8 text-center text-sm'>
          {data.items.length
            ? 'No deliverables match your filters.'
            : 'No deliverables yet. Confirming a sponsorship package creates them.'}
        </p>
      )}

      {Array.from(departments, ([name, items]) => (
        <section key={name}>
          <h2 className='mb-2 px-1 text-base font-semibold'>
            {name} <span className='font-normal'>({items.length})</span>
          </h2>
          {items.map((item) => (
            <DeliveryRow
              key={item.id}
              item={item}
              eventId={eventId}
              data={data}
              open={opened.has(item.id)}
              onToggle={() => toggle(item.id)}
              onRefresh={load}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
