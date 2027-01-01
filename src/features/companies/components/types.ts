// What the company screens share. Browser-safe: no server imports.

export type CompanyRole = 'SPONSOR' | 'EXHIBITOR' | 'BOTH';
export type InteractionChannel = 'NOTE' | 'EMAIL' | 'WHATSAPP' | 'CALL' | 'MEETING' | 'OTHER';

export interface PagedResult<T> {
  items: T[];
  nextCursor?: string;
}

export interface ContactIdentity {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  whatsapp: string | null;
}

export interface Contact extends ContactIdentity {
  revision: number;
  /** Null while the contact is active. */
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

export const roleLabels: Record<CompanyRole, string> = {
  SPONSOR: 'Sponsor',
  EXHIBITOR: 'Exhibitor',
  BOTH: 'Sponsor + Exhibitor'
};

export const roleOptions: { value: CompanyRole; label: string }[] = (
  ['EXHIBITOR', 'SPONSOR', 'BOTH'] as const
).map((value) => ({ value, label: roleLabels[value] }));

export const channelLabels: Record<InteractionChannel, string> = {
  NOTE: 'Note',
  EMAIL: 'Email',
  WHATSAPP: 'WhatsApp',
  CALL: 'Call',
  MEETING: 'Meeting',
  OTHER: 'Other'
};

export const channelOptions = Object.entries(channelLabels).map(([value, label]) => ({
  value: value as InteractionChannel,
  label
}));
