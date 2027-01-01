import { z } from 'zod';
import { companyLogo, saveCompanyLogo } from '@/features/companies/logo';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { ImageResult } from '@/server/entrypoint-policy';
import { requireAppOrigin } from '@/server/request-origin';

const logoQuery = z.object({ eventId: recordId.optional(), v: z.string().optional() });

export const GET = defineRoute('signed-in', async ({ params, query }, identity) => {
  const companyId = input(recordId, params.companyId);
  const { eventId, v } = input(logoQuery, query);
  // Only a versioned URL may be cached: the next logo gets a new one.
  return new ImageResult(await companyLogo(identity.userId!, companyId, eventId), Boolean(v));
});

export const POST = defineRoute(
  'signed-in',
  async ({ params, body, request }, identity) => {
    requireAppOrigin(request);
    return saveCompanyLogo(identity.userId!, input(recordId, params.companyId), body);
  },
  'multipart'
);
