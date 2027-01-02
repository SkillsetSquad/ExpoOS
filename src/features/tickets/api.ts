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
  allocationId: string | null;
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
  /** Reservations that are still running. */
  held: number;
  /** Sold out because of the event, a day or an allocation, which a registered person may not need. */
  capacityFull?: boolean;
  archived: boolean;
  credentials: { id: string; expiresAt: string | null; attendeeName: string | null }[];
};

export type Category = { id: string; name: string; position: number };
export type Allocation = {
  id: string;
  name: string;
  capacity: number;
  counting: 'PER_DAY' | 'EVENT';
  isDefault: boolean;
};
export type CapacityView = {
  dailyCapacity: number | null;
  holdMinutes: number;
  lowStockPercent: number;
  cancellationPolicy: 'RELEASE' | 'KEEP';
  publicCheckout: boolean;
  emailReady: boolean;
  /** `used` is the fullest day for an allocation counted per day. */
  allocations: (Allocation & { used: number; held: number })[];
  days: {
    day: string;
    override: number | null;
    capacity: number | null;
    used: number;
    held: number;
  }[];
  held: number;
  /** Cancelled places not yet given back. */
  kept: number;
  alerts: { label: string; level: 'LOW' | 'SOLD_OUT'; left: number }[];
};
export type TicketRequest = {
  id: string;
  ticketName: string;
  pricing: TicketForm['pricing'];
  attendeeName: string;
  status: string;
  reason: string | null;
};
export type IssuedTicket = {
  id: string;
  ticketTypeId: string;
  ticketName: string;
  attendeeName: string;
  code: string;
};
export type CapacityMovement = {
  id: string;
  reason: string;
  scope: 'Reservation' | 'Registration' | 'Ticket stock';
  heldDelta: number;
  committedDelta: number;
  retainedDelta: number;
  createdAt: string;
};
export type WaitlistRow = {
  id: string;
  revision: number;
  state: 'WAITING' | 'OFFERED' | 'CLAIMED' | 'EXPIRED' | 'CANCELLED';
  joinedAt: string;
  ticketName: string;
};
export type TicketDashboard = {
  movements: CapacityMovement[];
  waitlist: WaitlistRow[];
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
  capacity: CapacityView;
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
> & {
  category: string | null;
  /** Visitors can register for it here. */
  checkout: boolean;
};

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

export function publicCheckout<T>(
  slug: string,
  operation: 'hold' | 'confirm' | 'release' | 'forms',
  body: object
) {
  return apiClient<T>('/public/events/' + slug + '/checkout/' + operation, {
    method: 'POST',
    body: JSON.stringify(body),
    // A release sent while the page closes still goes through.
    keepalive: operation === 'release'
  });
}

export function publicTickets(slug: string) {
  return apiClient<{ items: PublicTicket[] }>('/public/events/' + slug + '/tickets');
}
