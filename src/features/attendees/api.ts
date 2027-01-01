import { apiClient } from '@/lib/api-client';
export type Option = { id: string; name: string };
export type Fields = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  state: string;
  city: string;
  company: string;
  companyId: string | null;
  jobTitle: string;
  industry: string;
  socials: string[];
  tags: string[];
  consent: boolean;
  source: string;
};
export type Person = Fields & {
  id: string;
  revision: number;
  verified: boolean;
  photo: string | null;
  createdAt: string;
  updatedAt: string;
  lastEvent: string | null;
};
export type Registration = {
  id: string;
  eventId: string;
  eventName: string;
  startDate: string | null;
  status: 'cancelled' | 'undated' | 'past' | 'upcoming';
  registeredAt: string;
  cancelledAt: string | null;
  source: string;
  answers: { question: string; answer: string }[];
  snapshot: Fields;
};
export type Profile = {
  person: Person;
  registrations: Registration[];
  notes: Entry[];
  activity: Entry[];
  events: Option[];
};
export type Entry = { at: string; actor: string; text: string };
export type RosterItem = {
  id: string;
  firstName: string;
  lastName: string;
  cancelledAt: string | null;
  attendeeId?: string;
  ticket?: { name: string; code?: string | null };
  email?: string;
  source?: string;
  registeredAt?: string;
  answers?: Registration['answers'];
  snapshot?: Partial<Fields>;
};
export type Page<T> = { items: T[]; total: number };
export type Directory = Page<Person> & { events: Option[]; sources: string[] };
export type Roster = Page<RosterItem> & { manager: boolean; canManage: boolean };
export type SaveResult = { id: string } | { duplicates: Person[]; exact: boolean };
export type Preview = {
  rows: { row: number; name: string; email: string; issue: string }[];
  token: string;
  ready: number;
};
export const personPath = (id: string) => '/admin/dashboard/attendees/' + id;
export function request<T>(operation: string, body?: object, eventId?: string) {
  return apiClient<T>(
    (eventId ? '/events/' + eventId : '') + '/attendees/' + operation,
    body ? { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) } : {}
  );
}
