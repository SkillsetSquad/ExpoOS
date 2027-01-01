import { apiClient } from '@/lib/api-client';

export const visibilityLabels = {
  PUBLIC: 'Public',
  HIDDEN: 'Hidden',
  INVITE_ONLY: 'Invite only',
  ACCESS_CODE: 'Access code',
  INTERNAL: 'Internal'
} as const;

export const statusLabels = {
  DRAFT: 'Draft',
  SCHEDULED: 'Scheduled',
  AVAILABLE: 'Available',
  PAUSED: 'Paused',
  SOLD_OUT: 'Sold out',
  SALES_ENDED: 'Sales ended',
  ARCHIVED: 'Archived'
} as const;

export type TicketStatus = keyof typeof statusLabels;
export type TicketForm = {
  categoryId: string | null;
  name: string;
  description: string;
  colour: string;
  pricing: 'FREE' | 'PAID';
  price: string;
  currency: string;
  taxMode: 'NONE' | 'INCLUSIVE' | 'EXCLUSIVE';
  taxLabel: string;
  taxRate: string;
  inventory: number;
  minPurchase: number;
  maxPurchase: number;
  maxPerAttendee: number;
  salesStart: string;
  salesEnd: string;
  validFrom: string;
  validThrough: string;
  benefits: string;
  terms: string;
  cancellationPolicy: string;
  approvalRequired: boolean;
  transferEligible: boolean;
  waitlistEligible: boolean;
  visibility: keyof typeof visibilityLabels;
  control: 'DRAFT' | 'OPEN' | 'PAUSED';
};

export type TicketRow = TicketForm & {
  id: string;
  revision: number;
  status: TicketStatus;
  reason: string;
  salesStartAt: string | null;
  salesEndAt: string | null;
  issued: number;
  archived: boolean;
  credentials: { id: string; expiresAt: string | null; attendeeName: string | null }[];
};

export type Category = { id: string; name: string; position: number };
export type TicketRequest = {
  id: string;
  ticketName: string;
  pricing: TicketForm['pricing'];
  attendeeName: string;
  status: string;
  reason: string | null;
};
export type IssuedTicket = { id: string; ticketName: string; attendeeName: string; code: string };
export type TicketDashboard = {
  event: {
    id: string;
    slug: string | null;
    name: string;
    timezone: string;
    currency: string;
    capacity: number | null;
    registered: number;
    expectedAttendance: number | null;
  };
  canConfigure: boolean;
  canIssue: boolean;
  tickets: TicketRow[];
  categories: Category[];
};

export type PublicTicket = Pick<
  TicketRow,
  | 'id'
  | 'name'
  | 'description'
  | 'colour'
  | 'pricing'
  | 'price'
  | 'currency'
  | 'taxMode'
  | 'taxLabel'
  | 'taxRate'
  | 'status'
  | 'benefits'
  | 'terms'
  | 'cancellationPolicy'
  | 'validFrom'
  | 'validThrough'
  | 'salesStart'
> & { category: string | null };

export function ticketRequest<T>(eventId: string, operation: string, body?: object) {
  return apiClient<T>(
    '/events/' + eventId + '/tickets/' + operation,
    body ? { method: 'POST', body: JSON.stringify(body) } : {}
  );
}

export function publicUnlock(slug: string, body: { token: string } | { code: string }) {
  return apiClient<{ items: PublicTicket[] }>('/public/events/' + slug + '/tickets', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}
