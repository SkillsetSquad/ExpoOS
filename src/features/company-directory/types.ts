// Types shared across the company-directory feature.
// These mirror what the API returns; keep them aligned with the README contract.
import type { CompanyRole, PagedResult } from '@/features/companies/components/types';

export interface CompanyManager {
  id: string;
  removedAt: string | null;
  user: { name: string; disabled: boolean };
}

export interface CompanySummary {
  id: string;
  name: string;
  website: string | null;
  industry: string | null;
  country: string | null;
  archivedAt: string | null;
  logoUrl: string | null;
  manager: CompanyManager | null;
  /** Counts returned by Prisma; transformed to `counts` in the API layer to avoid lint. */
  counts: { events: number; contacts: number };
}

/** As the server sends it. */
export type CompanySummaryRaw = Omit<CompanySummary, 'counts'> & {
  _count: CompanySummary['counts'];
};

export function toSummaries(page: PagedResult<CompanySummaryRaw>): PagedResult<CompanySummary> {
  return {
    ...page,
    items: page.items.map(({ _count, ...company }) => ({ ...company, counts: _count }))
  };
}

export interface EventLink {
  role: CompanyRole;
  revision: number;
  event: {
    id: string;
    name: string;
    city: string | null;
    startDate: string | null;
    endDate: string | null;
    status: string;
    currency: string;
  };
  contacts: Array<{ contactId: string }>;
  /** Has a confirmed package that is not cancelled. */
  holdsPackage: boolean;
  hasPayments: boolean;
}

export interface CompanyProfile {
  id: string;
  name: string;
  website: string | null;
  industry: string | null;
  country: string | null;
  archivedAt: string | null;
  logoUrl: string | null;
  email: string | null;
  whatsapp: string | null;
  revision: number;
  updatedAt: string;
  billingName: string | null;
  billingTaxId: string | null;
  billingEmail: string | null;
  /** Address line 1 — legacy free-text field preserved. */
  billingAddress: string | null;
  billingCountry: string | null;
  billingCity: string | null;
  billingPostalCode: string | null;
  manager: CompanyManager | null;
  events: EventLink[];
}

export interface SponsorshipPayment {
  id: string;
  eventId: string | null;
  currency: string;
  amount: string;
  paidOn: string;
  reference: string | null;
  receiptId: string | null;
}

export interface SponsorshipData {
  items: SponsorshipPayment[];
  totals: Array<{ currency: string; amount: string }>;
  nextCursor?: string;
}

export interface DuplicateCompany {
  id: string;
  name: string;
  website: string | null;
  archivedAt: string | null;
}

export type SaveCompanyResult =
  | { saved: true; company: { id: string; revision: number } }
  | { saved: false; duplicates: DuplicateCompany[] };

export interface Manager {
  id: string;
  name: string;
}
