import { apiRequest } from '@/lib/api-client';
export type Stage = { id: string; name: string; outcome: 'OPEN' | 'WON' | 'LOST' };
export type Option = { id: string; name: string };
export type Proposal = {
  packageId: string;
  name: string;
  price: string;
  revision: number;
  units: number;
  unitPrice: string;
  assignmentId: string | null;
  assignmentCancelled: boolean;
};
export type Deal = {
  id: string;
  revision: number;
  name: string;
  companyId: string;
  companyName: string;
  contactId: string | null;
  contactName: string | null;
  stageId: string;
  salespersonId: string | null;
  salespersonName: string | null;
  currency: string;
  value: string;
  expectedClose: string | null;
  dueAt: string | null;
  closedAt: string | null;
  lostReason: string | null;
  proposal: Proposal | null;
};
export type Pipeline = {
  manager: boolean;
  memberId: string;
  timezone: string;
  currency: string;
  version: number;
  stages: Stage[];
  reasons: Option[];
  people: Option[];
  deals: Deal[];
};
export type Details = {
  activity: { id: string; at: string; author: string; text: string }[];
  attachments: { id: string; name: string }[];
};
export type Company = { id: string; name: string; websiteDomain: string | null };
export async function sales<T = { saved: true }>(
  eventId: string,
  operation: string,
  body?: object
): Promise<T> {
  const r = await apiRequest(
    '/events/' + eventId + '/sales/' + operation,
    body ? { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) } : {}
  );
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Unable to load sales data.');
  return data;
}
