/** Shared types for the event-scoped Companies feature. No server imports. */

export type CompanyRole = 'SPONSOR' | 'EXHIBITOR' | 'BOTH';

export type InteractionChannel = 'NOTE' | 'EMAIL' | 'WHATSAPP' | 'CALL' | 'MEETING' | 'OTHER';

export interface EventCompanyListItem {
  id: string;
  name: string;
  website: string | null;
  logoUrl: string | null;
  archivedAt: string | null;
  link: {
    assignments?: { name: string; units: number }[];
    role: CompanyRole;
    revision: number;
  };
  lastInteractionAt: string | null;
}

export interface SearchCompanyItem {
  id: string;
  name: string;
  websiteDomain: string | null;
  link: { role: CompanyRole; revision: number } | null;
}

export interface EventCompanyContact {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  whatsapp: string | null;
}

export interface EventCompanyDetail {
  role: CompanyRole;
  revision: number;
  company: {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    country: string | null;
    logoUrl: string | null;
    archivedAt: string | null;
  };
  contacts: EventCompanyContact[];
}

export interface CompanyInteraction {
  id: string;
  eventId: string | null;
  contactId: string | null;
  channel: InteractionChannel;
  summary: string;
  occurredAt: string;
  createdAt: string;
  authorName: string;
}

export interface PagedResult<T> {
  items: T[];
  nextCursor?: string;
}
