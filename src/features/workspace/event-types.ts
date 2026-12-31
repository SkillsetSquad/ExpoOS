// Shared by server and client code. Keep zod and server imports out.

export const eventStatuses = [
  'DRAFT',
  'PLANNING',
  'PUBLISHED',
  'LIVE',
  'COMPLETED',
  'CANCELLED'
] as const;
export type EventStatus = (typeof eventStatuses)[number];

export const statusLabels: Record<EventStatus, string> = {
  DRAFT: 'Draft',
  PLANNING: 'Planning',
  PUBLISHED: 'Published',
  LIVE: 'Live',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled'
};

/** Statuses that a previously published event stays public in. */
export const publicStatuses: EventStatus[] = ['PUBLISHED', 'LIVE', 'COMPLETED', 'CANCELLED'];

/** Moving to one of these publishes the event and locks its slug. */
export function isPublishing(status: EventStatus) {
  return status === 'PUBLISHED' || status === 'LIVE';
}

export function isPublic(event: { everPublished: boolean; status: EventStatus }) {
  return event.everPublished && publicStatuses.includes(event.status);
}

export const imageKinds = ['logo', 'banner'] as const;
export type ImageKind = (typeof imageKinds)[number];
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
export const maxImageBytes = 5 * 1024 * 1024;

export type EventDetails = {
  id: string;
  name: string;
  slug: string;
  status: EventStatus;
  everPublished: boolean;
  revision: number;
  currency: string;
  timezone: string;
  startDate: string | null;
  endDate: string | null;
  country: string | null;
  city: string | null;
  venue: string | null;
  expectedAttendance: number | null;
  revenueTarget: string | null;
  expenseBudget: string | null;
  managerId: string | null;
  managerName: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
};

export function slugify(name: string) {
  return (
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 90)
      .replace(/^-|-$/g, '') || 'event'
  );
}

export function dateRange(start: string | null, end: string | null) {
  if (!start) return end;
  return end && end !== start ? start + ' – ' + end : start;
}

export function placeName(...parts: (string | null)[]) {
  return parts.filter(Boolean).join(', ');
}
