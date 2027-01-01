/** Browser-side API helpers for the event-scoped Companies endpoints. */
import type {
  CompanyRole,
  EventCompanyDetail,
  EventCompanyListItem,
  CompanyInteraction,
  PagedResult,
  SearchCompanyItem
} from './types';

const headers = { 'Content-Type': 'application/json', 'X-ExpoOS-Request': '1' };

function base(eventId: string) {
  return `/api/events/${eventId}/companies`;
}

export async function fetchEventCompanies(
  eventId: string,
  options?: { q?: string; after?: string; sponsors?: boolean }
): Promise<PagedResult<EventCompanyListItem>> {
  const params = new URLSearchParams();
  if (options?.q) params.set('q', options.q);
  if (options?.after) params.set('after', options.after);
  const url = `${base(eventId)}/${options?.sponsors ? 'sponsors' : 'list'}${params.size ? '?' + params : ''}`;
  const res = await fetch(url, { headers: { 'X-ExpoOS-Request': '1' } });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<PagedResult<EventCompanyListItem>>;
}

export async function searchEventCompanies(
  eventId: string,
  q: string,
  after?: string
): Promise<PagedResult<SearchCompanyItem>> {
  const params = new URLSearchParams({ q });
  if (after) params.set('after', after);
  const res = await fetch(`${base(eventId)}/search?${params}`, {
    headers: { 'X-ExpoOS-Request': '1' }
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<PagedResult<SearchCompanyItem>>;
}

export async function fetchEventCompanyDetail(
  eventId: string,
  companyId: string
): Promise<EventCompanyDetail> {
  const res = await fetch(`${base(eventId)}/profile?companyId=${companyId}`, {
    headers: { 'X-ExpoOS-Request': '1' }
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<EventCompanyDetail>;
}

export async function fetchEventCompanyActivity(
  eventId: string,
  companyId: string,
  after?: string
): Promise<PagedResult<CompanyInteraction>> {
  const params = new URLSearchParams({ companyId });
  if (after) params.set('after', after);
  const res = await fetch(`${base(eventId)}/activity?${params}`, {
    headers: { 'X-ExpoOS-Request': '1' }
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<PagedResult<CompanyInteraction>>;
}

export async function linkEventCompany(
  eventId: string,
  companyId: string,
  role: CompanyRole,
  revision?: number
): Promise<{ companyId: string; eventId: string; role: CompanyRole; revision: number }> {
  const res = await fetch(`${base(eventId)}/link`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ companyId, role, ...(revision !== undefined ? { revision } : {}) })
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function logEventInteraction(
  eventId: string,
  payload: {
    companyId: string;
    channel: string;
    summary: string;
    contactId?: string;
    occurredAt?: string;
  }
): Promise<{ id: string; occurredAt: string; authorName: string }> {
  const res = await fetch(`${base(eventId)}/log-interaction`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
