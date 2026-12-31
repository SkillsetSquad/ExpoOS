import { createCompanyUploadLimit, createCompanyWithLogo } from '@/features/companies/logo';
import { defineRoute } from '@/server/entrypoints';
import { requireAppOrigin } from '@/server/request-origin';

export const POST = defineRoute(
  'signed-in',
  async ({ body, request }, identity) => {
    requireAppOrigin(request);
    return createCompanyWithLogo(identity.userId!, body);
  },
  'multipart',
  createCompanyUploadLimit
);
