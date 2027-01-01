// Browser-side wrappers for the Companies API routes. A failure carries the server's message.
import type { Contact, Interaction, PagedResult } from '@/features/companies/components/types';
import { apiClient } from '@/lib/api-client';
import {
  toSummaries,
  type CompanySummary,
  type CompanySummaryRaw,
  type CompanyProfile,
  Manager,
  SaveCompanyResult,
  SponsorshipData,
  SponsorshipPayment
} from './types';

// ── Directory ──────────────────────────────────────────────────────────────

export async function listCompanies(
  params: Record<string, string>
): Promise<PagedResult<CompanySummary>> {
  return toSummaries(
    await apiClient<PagedResult<CompanySummaryRaw>>(
      '/companies/list?' + new URLSearchParams(params)
    )
  );
}

export function getCompanyProfile(companyId: string) {
  return apiClient<CompanyProfile>('/companies/profile?companyId=' + companyId);
}

export function listManagers(q = '') {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  return apiClient<PagedResult<Manager>>('/companies/managers?' + p);
}

// ── Contacts ──────────────────────────────────────────────────────────────

export function listContacts(companyId: string, after?: string, archived = false) {
  const p = new URLSearchParams({ companyId });
  if (after) p.set('after', after);
  if (archived) p.set('status', 'archived');
  return apiClient<PagedResult<Contact>>('/companies/contacts?' + p);
}

// ── Activity ──────────────────────────────────────────────────────────────

export function listInteractions(companyId: string, after?: string) {
  const p = new URLSearchParams({ companyId });
  if (after) p.set('after', after);
  return apiClient<PagedResult<Interaction>>('/companies/activity?' + p);
}

// ── Sponsorship ───────────────────────────────────────────────────────────

export function getSponsorship(companyId: string, after?: string) {
  const p = new URLSearchParams({ companyId });
  if (after) p.set('after', after);
  return apiClient<SponsorshipData>('/companies/sponsorship?' + p);
}

/**
 * Paginated receipt list for the refund selector.
 * GET /api/events/{eventId}/companies/receipts?companyId=...&currency=...&after=...
 * Returns payments (non-refunds) scoped to the given event and currency.
 */
export function listReceipts(eventId: string, companyId: string, currency: string, after?: string) {
  const p = new URLSearchParams({ companyId, currency });
  if (after) p.set('after', after);
  return apiClient<PagedResult<SponsorshipPayment>>(`/events/${eventId}/companies/receipts?` + p);
}

// ── Mutations ─────────────────────────────────────────────────────────────

function post<T>(path: string, body: unknown) {
  return apiClient<T>('/companies/' + path, { method: 'POST', body: JSON.stringify(body) });
}

export function saveCompany(
  body: Record<string, unknown>,
  logo?: File | null
): Promise<SaveCompanyResult> {
  // With a logo file use multipart POST /companies/create-with-logo (creation only).
  if (logo && !body.companyId) {
    const form = new FormData();
    form.set('details', JSON.stringify(body));
    form.set('logo', logo);
    return apiClient<SaveCompanyResult>('/companies/create-with-logo', {
      method: 'POST',
      body: form
    });
  }
  return post<SaveCompanyResult>(body.companyId ? 'update' : 'create', body);
}

export function archiveCompany(companyId: string, revision: number, archived: boolean) {
  return post<{ revision: number }>('archive', { companyId, revision, archived });
}

export function saveContact(body: Record<string, unknown>) {
  return post<Contact>(body.contactId ? 'update-contact' : 'create-contact', body);
}

export function archiveContact(
  companyId: string,
  contactId: string,
  revision: number,
  archived: boolean
) {
  return post<{ revision: number }>('archive-contact', {
    companyId,
    contactId,
    revision,
    archived
  });
}

export function logInteraction(body: Record<string, unknown>) {
  return post<{ id: string }>('log-interaction', body);
}

export function recordPayment(eventId: string, body: object) {
  return apiClient<SponsorshipPayment>(`/events/${eventId}/companies/record-payment`, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export function uploadLogo(companyId: string, revision: number, file: File | null) {
  const form = new FormData();
  form.set('revision', String(revision));
  if (file) form.set('file', file);
  else form.set('remove', '1');
  return apiClient<{ revision: number; logoUrl: string | null }>('/companies/logo/' + companyId, {
    method: 'POST',
    body: form
  });
}
