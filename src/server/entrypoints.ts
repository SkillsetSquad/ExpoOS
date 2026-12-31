import 'server-only';
import { createEntrypoints } from './entrypoint-policy';
import { readAccount } from '@/features/auth/operations';
export const { defineRoute } = createEntrypoints(async () => ({
  userId: (await readAccount())?.id ?? null
}));
