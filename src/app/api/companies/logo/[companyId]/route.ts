import { z } from 'zod';
import { companyLogo, saveCompanyLogo } from '@/features/companies/logo';
import { input, recordId } from '@/features/workspace/validation';
import { defineRoute } from '@/server/entrypoints';
import { ImageResult } from '@/server/entrypoint-policy';
import { requireAppOrigin } from '@/server/request-origin';

const logoQuery = z.object({ eventId: recordId.optional() });

export const GET = defineRoute('signed-in', async ({ params, query }, identity) => {
  const companyId = input(recordId, params.companyId);
  const { eventId } = input(logoQuery, query);
  return new ImageResult(await companyLogo(identity.userId!, companyId, eventId), false);
});

export const POST = defineRoute(
  'signed-in',
  async ({ params, body, request }, identity) => {
    requireAppOrigin(request);
    return saveCompanyLogo(identity.userId!, input(recordId, params.companyId), body);
  },
  'multipart'
);
