import 'server-only';
import { appOrigin } from '@/features/auth/config';
import type { ApiKeyPrincipal } from './keys';
import { apiBasePath, type Access, type Resource } from './scopes';

export type ParamType = 'string' | 'integer' | 'boolean' | 'array' | 'object' | 'file';
export type Param = { name: string; type: ParamType; required?: boolean; description: string };

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type Call = {
  key: ApiKeyPrincipal;
  /** The actor ID to hand to feature services. */
  userId: string;
  params: Record<string, string>;
  query: Record<string, string>;
  /** A JSON object, or the FormData of a multipart operation. */
  body: never;
};

export type Operation = {
  /** URL slug of the docs page, such as `get-event`. Unique within its group. */
  id: string;
  /** "Verb a noun", such as "Get an event". */
  title: string;
  method: Method;
  path: string;
  access: Access;
  summary: string;
  notes?: string[];
  query?: Param[];
  body?: Param[];
  multipart?: boolean;
  /**
   * `any` only when the operation itself limits its result to the key's events. `all-events` for
   * an event path that reads data shared between events.
   */
  reach?: 'any' | 'all-events';
  status?: 201;
  example?: { query?: Record<string, string>; body?: Record<string, unknown> };
  /** An example of the JSON returned, or a sentence for a file download. */
  response: object | string;
  /** Errors worth knowing beyond the ones every operation shares. */
  errors?: [number, string][];
  run: (call: Call) => Promise<unknown>;
};

export type Group = {
  id: string;
  title: string;
  description: string;
  /** Permission needed. Without one, any valid key may call the group. */
  resource?: Resource;
  operations: Operation[];
};

/** Which keys an operation accepts. Anything not about one event needs a key for all events. */
export function reachOf(operation: Pick<Operation, 'path' | 'reach'>) {
  if (operation.reach) return operation.reach;
  return operation.path.includes('{eventId}') ? 'event' : 'all-events';
}

export function apiUrl(path: string) {
  return appOrigin + apiBasePath + path;
}

export const str = (name: string, description: string, required = false): Param => ({
  name,
  type: 'string',
  required,
  description
});
export const int = (name: string, description: string, required = false): Param => ({
  ...str(name, description, required),
  type: 'integer'
});
export const bool = (name: string, description: string, required = false): Param => ({
  ...str(name, description, required),
  type: 'boolean'
});
export const list = (name: string, description: string, required = false): Param => ({
  ...str(name, description, required),
  type: 'array'
});
export const obj = (name: string, description: string, required = false): Param => ({
  ...str(name, description, required),
  type: 'object'
});
export const file = (name: string, description: string, required = false): Param => ({
  ...str(name, description, required),
  type: 'file'
});

export const revision = int(
  'revision',
  'The revision you last read. If the record has changed since, the call returns 409.',
  true
);
export const after = str('after', 'The nextCursor of the previous page.');

/** IDs used in documentation examples. */
export const sample = {
  event: 'cm5evt0000000000000000001',
  form: 'cm5frm0000000000000000001',
  formVersion: 'cm5fmv0000000000000000001',
  company: 'cm5cmp0000000000000000001',
  contact: 'cm5con0000000000000000001',
  package: 'cm5pkg0000000000000000001',
  agreement: 'cm5agr0000000000000000001',
  deliverable: 'cm5del0000000000000000001',
  deal: 'cm5dea0000000000000000001',
  stage: 'cm5stg0000000000000000001',
  file: 'cm5fil0000000000000000001',
  attendee: 'cm5att0000000000000000001',
  registration: 'cm5reg0000000000000000001',
  member: 'cm5mem0000000000000000001',
  invitation: 'cm5inv0000000000000000001',
  payment: 'cm5pay0000000000000000001',
  ticketType: 'cm5tty0000000000000000001',
  category: 'cm5cat0000000000000000001',
  credential: 'cm5crd0000000000000000001',
  allocation: 'cm5all0000000000000000001',
  reservation: 'cm5res0000000000000000001',
  entry: 'cm5wlt0000000000000000001',
  ticket: 'cm5tkt0000000000000000001',
  ticketRequest: 'cm5trq0000000000000000001',
  interaction: 'cm5int0000000000000000001',
  requestId: '3f1c9a4e-5b7d-4e2a-9c61-8a0d2f4b6e10',
  time: '2027-01-15T09:30:00.000Z'
} as const;

/** Feature services answer a likely duplicate with data. The API answers it with 409. */
export function duplicateResponse(duplicates: unknown, flag: string) {
  return Response.json(
    { error: 'A similar record already exists. Send ' + flag + ' to save anyway.', duplicates },
    { status: 409, headers: { 'Cache-Control': 'no-store' } }
  );
}
