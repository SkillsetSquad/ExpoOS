// Browser-side wrappers for the Companies API routes.
// GET requests use apiClient; POST mutations use apiRequest so the JSON error body is accessible.
import { apiClient, apiRequest } from '@/lib/api-client';
import type {
  CompanySummary,
  CompanyProfile,
  Contact,
  Interaction,
  Manager,
  PagedResult,
  SaveCompanyResult,
  SponsorshipData,
  SponsorshipPayment
} from './types';

// ── Directory ──────────────────────────────────────────────────────────────

type CompanySummaryRaw = Omit<CompanySummary, 'counts'> & { _count: CompanySummary['counts'] };

export async function listCompanies(
  params: Record<string, string>
): Promise<PagedResult<CompanySummary>> {
  const raw = await apiClient<PagedResult<CompanySummaryRaw>>(
    '/companies/list?' + new URLSearchParams(params)
  );
  return {
    ...raw,
    items: raw.items.map(({ _count, ...co }) => ({ ...co, counts: _count }))
  };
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

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await apiRequest('/companies/' + path, {
    method: 'POST',
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Request failed.');
  return data as T;
}

export async function saveCompany(
  body: Record<string, unknown>,
  logo?: File | null
): Promise<SaveCompanyResult> {
  // With a logo file use multipart POST /companies/create-with-logo (creation only).
  if (logo && !body.companyId) {
    const form = new FormData();
    form.set('details', JSON.stringify(body));
    form.set('logo', logo);
    const res = await apiRequest('/companies/create-with-logo', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Request failed.');
    return data as SaveCompanyResult;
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

export async function uploadLogo(
  companyId: string,
  revision: number,
  file: File | null
): Promise<{ revision: number; logoUrl: string | null }> {
  const form = new FormData();
  form.set('revision', String(revision));
  if (file) form.set('file', file);
  else form.set('remove', '1');
  const res = await apiRequest('/companies/logo/' + companyId, { method: 'POST', body: form });
  const data = await res.json();
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Logo upload failed.');
  return data as { revision: number; logoUrl: string | null };
}
