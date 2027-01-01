import { useEffect, useState, useCallback } from 'react';
import { ApiError, apiClient } from '@/lib/api-client';

export type Line = {
  department?: string | null;
  ownerId?: string | null;
  deadline?: string | null;
  deadlineOffsetDays?: number | null;
  label: string;
  quantity: number;
  unit: string;
};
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
type Catalogue = {
  members: { id: string; name: string }[];
  startDate: string | null;
  currency: string;
  catalogueVersion: string;
  items: Offer[];
};

function request<T>(eventId: string, path: string, body?: object) {
  return apiClient<T>(
    '/events/' + eventId + '/companies/' + path,
    body && { method: 'POST', body: JSON.stringify(body) }
  );
}

/** The server turned the request down, so sending it again cannot have saved anything. */
const definitive = ({ status }: ApiError) =>
  status >= 400 && status < 500 && status !== 408 && status !== 429;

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
        if (e instanceof ApiError && definitive(e)) rejected?.(e.status);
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
    eventId,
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
