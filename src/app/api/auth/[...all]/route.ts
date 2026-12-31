import { defineRoute } from '@/server/entrypoints';
import { authEndpoint } from '@/features/auth/operations';
export const GET = defineRoute('public', authEndpoint);
export const POST = defineRoute('public', authEndpoint);
