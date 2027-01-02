import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';

/** The API key a request is running as. It exists only while that request's operation runs. */
export type ApiPrincipal = {
  actorId: string;
  name: string;
  /** Whether it may confirm or release sponsorship packages. */
  agreements: boolean;
  /** Whether it may handle ticket holders, who are attendees. */
  attendees: boolean;
  /** Limited to some events, so it must not read data shared between them. */
  eventOnly: boolean;
};

const store = new AsyncLocalStorage<ApiPrincipal>();

export function runAsApiKey<T>(principal: ApiPrincipal, operation: () => Promise<T>): Promise<T> {
  return store.run(principal, operation);
}

/** The key behind this actor ID, if this call is running as it. A bare ID grants nothing. */
export function apiPrincipal(actorId: string) {
  const principal = store.getStore();
  return principal?.actorId === actorId ? principal : undefined;
}
