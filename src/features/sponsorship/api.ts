import { useEffect, useState, useCallback } from 'react';
import { apiRequest } from '@/lib/api-client';

export type Line = { label: string; quantity: number; unit: string };
export type Terms = {
  name: string;
  description: string;
  price: string;
  benefits: Line[];
  deliverables: Line[];
};
type Saved = { id: string; revision: number; archived: boolean; currency: string };
export type Offer = Terms &
  Saved & { position: number; capacity: number | null; assigned: number; remaining: number | null };
export type Deal = Omit<Terms, 'deliverables'> &
  Saved & {
    units: number;
    total: string;
    unitPrice: string;
    confirmedAt: string;
    cancelledAt: string | null;
    deliverables: (Line & { id: string; completed: number })[];
  };
type Catalogue = { currency: string; catalogueVersion: string; items: Offer[] };

class RequestError extends Error {
  constructor(
    message: string,
    readonly definitive: boolean,
    readonly status: number
  ) {
    super(message);
  }
}

async function request<T>(eventId: string, path: string, body?: object): Promise<T> {
  const response = await apiRequest(
    '/events/' + eventId + '/companies/' + path,
    body ? { method: 'POST', body: JSON.stringify(body) } : {}
  );
  const data = await response.json();
  if (!response.ok)
    throw new RequestError(
      data.error || 'Could not update sponsorship.',
      response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408 &&
        response.status !== 429,
      response.status
    );
  return data;
}

export function useSponsorship(eventId: string, companyId?: string, currency?: string) {
  const [data, setData] = useState<Catalogue & { deals: Deal[] }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [catalogue, agreements] = await Promise.all([
      request<Catalogue>(eventId, 'packages'),
      companyId
        ? request<{ items: Deal[] }>(eventId, 'assignments?companyId=' + companyId)
        : { items: [] }
    ]);
    return { ...catalogue, deals: agreements.items };
  }, [eventId, companyId]);
  useEffect(() => {
    void load()
      .then(setData)
      .catch((e) => setError(e.message));
    // A saved event currency change requires a fresh catalogue without remounting the editor.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [load, currency]);
  async function save(
    path: string,
    body: object,
    done?: () => void,
    rejected?: (status: number) => void
  ) {
    setBusy(true);
    setError('');
    try {
      try {
        await request(eventId, path, body);
      } catch (e) {
        if (e instanceof RequestError && e.definitive) rejected?.(e.status);
        throw e;
      }
      done?.();
      setData(await load());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save.');
    } finally {
      setBusy(false);
    }
  }
  return {
    data,
    busy,
    error,
    save,
    reload: () => {
      setError('');
      void load()
        .then(setData)
        .catch((e) => setError(e.message));
    }
  };
}
