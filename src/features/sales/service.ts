import { workspaceSnapshot, workspaceTransaction } from '@/features/workspace/data';
import { OperationError } from '@/server/entrypoint-policy';
import { salesContext, type Context } from './context';
import type { Pipeline } from './api';
import { configure, pipeline } from './pipeline';
import { addNote, details, download, upload } from './activity';
import { linkCompany, newCompany, contacts, searchCompanies } from './companies';
import { moveDeal, saveDeal, confirmDeal } from './deals';

type Handler = (ctx: Context, payload: unknown) => Promise<unknown>;
const reads = new Map<string, Handler>([
  ['pipeline', pipeline],
  ['details', details],
  ['contacts', contacts],
  ['search', searchCompanies],
  ['download', download]
]);
const writes = new Map<string, Handler>([
  ['configure', configure],
  ['save', saveDeal],
  ['move', moveDeal],
  ['confirm', confirmDeal],
  ['note', addNote],
  ['company', newCompany],
  ['link', linkCompany],
  ['upload', upload]
]);
export function salesOperation(
  userId: string,
  eventId: string,
  operation: unknown,
  payload: unknown,
  write: boolean
) {
  const handler = typeof operation === 'string' && (write ? writes : reads).get(operation);
  if (!handler) throw new OperationError(404);
  const transaction = write ? workspaceTransaction : workspaceSnapshot;
  return transaction(async (tx) => {
    // Keep timestamps unambiguous even with a non-UTC database session.
    await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
    return handler(await salesContext(tx, userId, eventId), payload);
  });
}

/** For server-rendered pages; the same access check as the API. */
export function salesPipeline(userId: string, eventId: string, dealId?: string) {
  return salesOperation(userId, eventId, 'pipeline', dealId, false) as Promise<Pipeline>;
}
