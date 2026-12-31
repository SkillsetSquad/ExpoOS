// Types shared across the company-directory feature.
// These mirror what the API returns; keep them aligned with the README contract.

export type CompanyRole = 'SPONSOR' | 'EXHIBITOR' | 'BOTH';
export type InteractionChannel = 'NOTE' | 'EMAIL' | 'WHATSAPP' | 'CALL' | 'MEETING' | 'OTHER';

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

export interface Contact {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  whatsapp: string | null;
  revision: number;
  /** Null for active contacts; ISO string when archived. Backend returns this field. */
  archivedAt: string | null;
}

export interface Interaction {
  id: string;
  eventId: string | null;
  contactId: string | null;
  channel: InteractionChannel;
  summary: string;
  occurredAt: string;
  createdAt: string;
  authorName: string;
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

export interface PagedResult<T> {
  items: T[];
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

export const channelLabels: Record<InteractionChannel, string> = {
  NOTE: 'Note',
  EMAIL: 'Email',
  WHATSAPP: 'WhatsApp',
  CALL: 'Call',
  MEETING: 'Meeting',
  OTHER: 'Other'
};

export const roleLabels: Record<CompanyRole, string> = {
  SPONSOR: 'Sponsor',
  EXHIBITOR: 'Exhibitor',
  BOTH: 'Sponsor + Exhibitor'
};
