import 'server-only';

import { randomUUID } from 'node:crypto';
import { getAuth } from '@/features/auth/api/data/provider';
import { activeOwner, type Database, type Transaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { OperationError } from '@/server/entrypoint-policy';

export async function requireEmailOwner(db: Database, userId: string) {
  if (!(await activeOwner(db, { id: userId, disabled: false }))) throw new OperationError(403);
  return db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true, email: true }
  });
}

export async function limitEmailRequests(
  tx: Transaction,
  purpose: 'settings' | 'test' = 'settings'
) {
  const key = 'email-' + purpose + '/' + organizationId;
  const now = Date.now();
  const last = await tx.rateLimit.findUnique({ where: { key } });
  const current = last && now - Number(last.lastRequest) < 60_000;
  if (current && last.count >= 5)
    throw new OperationError(429, 'Too many email settings requests. Try again in a minute.');
  await tx.rateLimit.upsert({
    where: { key },
    create: { id: randomUUID(), key, count: 1, lastRequest: now },
    update: current ? { count: { increment: 1 } } : { count: 1, lastRequest: now }
  });
}

export async function confirmEmailPassword(headers: Headers, password: string) {
  try {
    const result = await (await getAuth()).api.verifyPassword({ headers, body: { password } });
    if (result.status) return;
  } catch {
    // Return a stable message and never log the password or the library error.
  }
  throw new OperationError(403, 'Enter your current password to change email settings.');
}
