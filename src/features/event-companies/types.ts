/** Shared types for the event-scoped Companies feature. No server imports. */
import type { CompanyRole, ContactIdentity } from '@/features/companies/components/types';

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
  contacts: ContactIdentity[];
}
