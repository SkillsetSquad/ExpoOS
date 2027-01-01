/** Browser-side API helpers for the event-scoped Companies endpoints. */
import type {
  CompanyRole,
  Interaction,
  InteractionChannel,
  PagedResult
} from '@/features/companies/components/types';
import { apiClient } from '@/lib/api-client';
import type { EventCompanyDetail, EventCompanyListItem, SearchCompanyItem } from './types';

function base(eventId: string) {
  return `/events/${eventId}/companies`;
}

function post<T>(eventId: string, operation: string, body: object) {
  return apiClient<T>(`${base(eventId)}/${operation}`, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export function fetchEventCompanies(
  eventId: string,
  options?: { q?: string; after?: string; sponsors?: boolean }
) {
  const params = new URLSearchParams();
  if (options?.q) params.set('q', options.q);
  if (options?.after) params.set('after', options.after);
  const url = `${base(eventId)}/${options?.sponsors ? 'sponsors' : 'list'}${params.size ? '?' + params : ''}`;
  return apiClient<PagedResult<EventCompanyListItem>>(url);
}

export function searchEventCompanies(eventId: string, q: string, after?: string) {
  const params = new URLSearchParams({ q });
  if (after) params.set('after', after);
  return apiClient<PagedResult<SearchCompanyItem>>(`${base(eventId)}/search?${params}`);
}

export function fetchEventCompanyDetail(eventId: string, companyId: string) {
  return apiClient<EventCompanyDetail>(`${base(eventId)}/profile?companyId=${companyId}`);
}

export function fetchEventCompanyActivity(eventId: string, companyId: string, after?: string) {
  const params = new URLSearchParams({ companyId });
  if (after) params.set('after', after);
  return apiClient<PagedResult<Interaction>>(`${base(eventId)}/activity?${params}`);
}

export function linkEventCompany(
  eventId: string,
  companyId: string,
  role: CompanyRole,
  revision?: number
) {
  return post<{ companyId: string; eventId: string; role: CompanyRole; revision: number }>(
    eventId,
    'link',
    { companyId, role, revision }
  );
}

export function assignEventContacts(
  eventId: string,
  body: { companyId: string; revision: number; contactIds: string[] }
) {
  return post<{ revision: number }>(eventId, 'assign-contacts', body);
}

export function logEventInteraction(
  eventId: string,
  body: {
    companyId: string;
    channel: InteractionChannel;
    summary: string;
    contactId?: string;
    occurredAt?: string;
  }
) {
  return post<{ id: string; occurredAt: string; authorName: string }>(
    eventId,
    'log-interaction',
    body
  );
}
