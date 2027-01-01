import { openApiDocument } from '@/features/api/openapi';
import { defineRoute } from '@/server/entrypoints';

// Public: it describes the open-source code, and holds no data from this installation.
export const GET = defineRoute('public', async () => Response.json(openApiDocument()));
