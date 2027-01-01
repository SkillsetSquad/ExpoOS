// Browser-side fetch wrapper for this app's own route handlers (src/app/api/*).
// Requests are same-origin, so the auth session cookie goes along automatically.
const BASE_URL = '/api';

export function apiRequest(endpoint: string, options?: RequestInit): Promise<Response> {
  const headers = new Headers(options?.headers);
  if (
    options?.body != null &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-ExpoOS-Request', '1');

  return fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    mode: 'same-origin',
    credentials: 'same-origin',
    headers
  });
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/** Sends a request and returns its JSON. A failure carries the server's own message. */
export async function apiClient<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const res = await apiRequest(endpoint, options);
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null)
    throw new ApiError(data?.error ?? 'The request failed. Try again.', res.status);
  return data as T;
}
