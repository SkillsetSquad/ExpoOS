import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { pendingInvitation, revokeInvitations } from '@/features/workspace/invitations';
import {
  allEventIds,
  audit,
  requireManager,
  workspaceTransaction,
  type Transaction
} from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { input, recordId } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import { countInWindow } from '@/server/rate-limit';
import { allScopes, requestsPerMinute, resources, type Resource } from './scopes';

const keyPattern = /^Bearer (expo_[A-Za-z0-9_-]{43})$/;
const maxActiveKeys = 100;

function digest(key: string) {
  return createHash('sha256').update(key).digest('hex');
}

/** The ID a key acts under in audit entries, interactions and histories. */
export function keyActorId(id: string) {
  return 'apikey:' + id;
}

const keyInput = z
  .object({
    name: z.string().trim().min(1, 'Name the key.').max(100),
    allEvents: z.boolean(),
    eventIds: z.array(recordId).max(500).default([]),
    scopes: z
      .array(z.enum(allScopes))
      .min(1, 'Give the key at least one permission.')
      .transform((scopes) => [...new Set(scopes)])
  })
  .strict();

export async function createApiKey(userId: string, body: unknown) {
  const data = input(keyInput, body);
  const eventIds = data.allEvents ? [] : [...new Set(data.eventIds)];
  if (!data.allEvents) {
    if (!eventIds.length) throw new OperationError(400, 'Choose at least one event.');
    if (data.scopes.some((scope) => resources[scope.split(':')[0] as Resource].allEventsOnly))
      throw new OperationError(400, 'Team and activity log access need a key for all events.');
  }
  const key = 'expo_' + randomBytes(32).toString('base64url');
  return workspaceTransaction(async (tx) => {
    const { user } = await requireManager(tx, userId);
    if ((await tx.apiKey.count({ where: { organizationId, revokedAt: null } })) >= maxActiveKeys)
      throw new OperationError(409, 'Revoke a key before creating another one.');
    if (
      (await tx.event.count({ where: { organizationId, id: { in: eventIds } } })) !==
      eventIds.length
    )
      throw new OperationError(400, 'Select existing events.');
    const row = await tx.apiKey.create({
      data: {
        organizationId,
        name: data.name,
        prefix: key.slice(0, 12),
        tokenDigest: digest(key),
        scopes: data.scopes,
        allEvents: data.allEvents,
        eventIds,
        createdById: user.id,
        createdByName: user.name
      }
    });
    await audit(tx, {
      action: 'api_key.created',
      actor: user,
      targetId: row.id,
      targetLabel: row.name,
      affectedEventIds: data.allEvents ? await allEventIds(tx) : eventIds,
      details: { allEvents: data.allEvents, scopes: data.scopes }
    });
    // The only time the key itself leaves the server.
    return { id: row.id, key };
  });
}

type StoredKey = { id: string; name: string; allEvents: boolean; eventIds: string[] };

/** Invitations a key sent stop working with it. */
async function revokeKeys(tx: Transaction, keys: StoredKey[], actor: { id: string; name: string }) {
  if (!keys.length) return;
  await tx.apiKey.updateMany({
    where: { id: { in: keys.map((key) => key.id) } },
    data: { revokedAt: new Date() }
  });
  const actors = keys.map((key) => keyActorId(key.id));
  const sent = await tx.invitation.findMany({
    where: {
      organizationId,
      ...pendingInvitation,
      OR: [{ invitedById: { in: actors } }, { lastIssuedById: { in: actors } }]
    },
    select: { id: true, email: true }
  });
  await revokeInvitations(tx, sent, actor);
  for (const key of keys)
    await audit(tx, {
      action: 'api_key.revoked',
      actor,
      targetId: key.id,
      targetLabel: key.name,
      affectedEventIds: key.allEvents ? await allEventIds(tx) : key.eventIds
    });
}

export function revokeApiKey(userId: string, id: string) {
  return workspaceTransaction(async (tx) => {
    const { user } = await requireManager(tx, userId);
    const key = await tx.apiKey.findFirst({ where: { id, organizationId, revokedAt: null } });
    if (!key) throw new OperationError(404);
    await revokeKeys(tx, [key], user);
    return { revoked: true };
  });
}

/** Someone who is no longer an admin must not keep a way in. */
export async function revokeApiKeysCreatedBy(
  tx: Transaction,
  creatorId: string,
  actor: { id: string; name: string }
) {
  const keys = await tx.apiKey.findMany({
    where: { organizationId, createdById: creatorId, revokedAt: null }
  });
  await revokeKeys(tx, keys, actor);
}

export async function listApiKeys(userId: string) {
  const db = getPrisma();
  await requireManager(db, userId);
  return db.apiKey.findMany({
    where: { organizationId },
    // Active keys come first, so one can never drop off the list and become impossible to revoke.
    orderBy: [
      { revokedAt: { sort: 'desc', nulls: 'first' } },
      { createdAt: 'desc' },
      { id: 'desc' }
    ],
    take: 200,
    omit: { tokenDigest: true }
  });
}

export type ApiKeyPrincipal = {
  id: string;
  name: string;
  actorId: string;
  allEvents: boolean;
  eventIds: string[];
  scopes: string[];
};

export async function authenticateApiKey(header: string | null): Promise<ApiKeyPrincipal | null> {
  const key = header?.match(keyPattern)?.[1];
  if (!key) return null;
  const db = getPrisma();
  const row = await db.apiKey.findFirst({
    where: { tokenDigest: digest(key), organizationId, revokedAt: null }
  });
  if (!row) return null;
  // One write a minute is enough to show whether a key is in use.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000)
    await db.apiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  const { id, name, allEvents, eventIds, scopes } = row;
  return { id, name, actorId: keyActorId(id), allEvents, eventIds, scopes };
}

export async function countRequest(keyId: string) {
  const { count, retryAfter } = await countInWindow('api/' + keyId);
  return {
    allowed: count <= requestsPerMinute,
    remaining: Math.max(0, requestsPerMinute - count),
    retryAfter
  };
}
