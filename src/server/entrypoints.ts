import 'server-only';
import { createEntrypoints } from './entrypoint-policy';
import { readAccount } from '@/features/auth/operations';
export const { defineRoute } = createEntrypoints(
  async () => ({ userId: (await readAccount())?.id ?? null }),
  // The path only: query strings can carry reset and verification tokens.
  (error, request) =>
    console.error('ExpoOS request failed', request.method, new URL(request.url).pathname, error)
);
