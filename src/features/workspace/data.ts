import 'server-only';

import { Prisma } from '@prisma/expoos-client';
import type { PrismaClient } from '@prisma/expoos-client';
import { getPrisma } from '@/server/db/prisma';
import { apiPrincipal, type ApiPrincipal } from '@/server/api-principal';
import { OperationError } from '@/server/entrypoint-policy';
import {
  eventAreasFor,
  managesWorkspace,
  organizationId,
  type AuditAction,
  type Grant,
  type WorkspaceEvent,
  type WorkspaceRole
} from './model';
import type { ImageKind } from './event-types';
import { recordId } from './validation';

export type Transaction = Prisma.TransactionClient;
export type Database = Transaction | PrismaClient;

/** Revoke work inherited by a membership, including memberships removed before this cleanup existed. */
export async function revokeDeliveryOwnership(tx: Transaction, ownerId: string) {
  // One statement at a time: a transaction has a single connection.
  const lines = await tx.sponsorshipLine.updateManyAndReturn({
    where: { ownerId },
    data: { ownerId: null },
    select: { packageId: true }
  });
  const deliveries = await tx.sponsorshipDelivery.updateManyAndReturn({
    where: { ownerId },
    data: { ownerId: null, revision: { increment: 1 } },
    select: { assignmentId: true }
  });
  await tx.sponsorshipPackage.updateMany({
    where: { id: { in: lines.map((line) => line.packageId) } },
    data: { revision: { increment: 1 } }
  });
  await tx.sponsorshipAssignment.updateMany({
    where: { id: { in: deliveries.map((delivery) => delivery.assignmentId) } },
    data: { revision: { increment: 1 } }
  });
}

const maxAttempts = 10;

function isWriteConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError)
    return error.code === 'P2034' || error.code === 'P2002';
  // The Postgres driver adapter reports some serialization failures without a Prisma code.
  return (
    error instanceof Error &&
    error.name === 'DriverAdapterError' &&
    (error.cause as { kind?: string } | undefined)?.kind === 'TransactionWriteConflict'
  );
}

export async function workspaceTransaction<T>(
  operation: (tx: Transaction) => Promise<T>,
  options: {
    isolationLevel: Prisma.TransactionIsolationLevel;
    maxWait?: number;
    timeout?: number;
    attempts?: number;
  } = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
): Promise<T> {
  const { attempts = maxAttempts, ...transactionOptions } = options;
  for (let attempt = 1; ; attempt++) {
    try {
      return await getPrisma().$transaction(operation, transactionOptions);
    } catch (error) {
      if (!isWriteConflict(error)) throw error;
      if (attempt === attempts)
        throw options.attempts
          ? new OperationError(503, 'Capacity is busy. Retry shortly with the same request ID.')
          : new OperationError(409, 'The workspace changed. Try again.');
      // A random delay keeps competing requests from colliding again in step.
      await new Promise((resolve) => setTimeout(resolve, Math.random() * attempt * 25));
    }
  }
}

/** A consistent view for reads. Unlike a write, it never conflicts, so nothing is retried. */
export function workspaceSnapshot<T>(operation: (tx: Transaction) => Promise<T>): Promise<T> {
  return getPrisma().$transaction(operation, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead
  });
}

/** What an API key may do: the same as an admin. Its events and permissions are checked by the API. */
async function apiKeyMembership(db: Database, { actorId, name }: ApiPrincipal) {
  return {
    id: actorId,
    organizationId,
    userId: actorId,
    role: 'ADMIN' as const,
    revision: 0,
    removedAt: null,
    user: { id: actorId, name, email: '' },
    grants: [] as Prisma.EventGrantGetPayload<object>[],
    organization: await db.organization.findUniqueOrThrow({ where: { id: organizationId } })
  };
}

export async function activeMembership(db: Database, userId: string) {
  const key = apiPrincipal(userId);
  if (key) return apiKeyMembership(db, key);
  return db.membership.findFirst({
    where: { organizationId, userId, removedAt: null, user: { disabled: false } },
    include: {
      user: { select: { id: true, name: true, email: true } },
      grants: true,
      organization: true
    }
  });
}

export const ownerMembership = { organizationId, role: 'OWNER', removedAt: null } as const;

export function activeOwner(db: Database, user?: Prisma.UserWhereInput) {
  return db.membership.findFirst({
    where: { ...ownerMembership, user },
    select: { id: true }
  });
}

export async function requireManager(db: Database, userId: string) {
  const member = await activeMembership(db, userId);
  if (!member || !managesWorkspace(member.role)) throw new OperationError(403);
  return member;
}

type MemberScope = { id: string; role: WorkspaceRole };

/** Events this member may open: all for owners and admins, otherwise managed or assigned ones. */
export function visibleEvents({ id, role }: MemberScope): Prisma.EventWhereInput {
  if (managesWorkspace(role)) return { organizationId };
  return {
    organizationId,
    OR: [
      { managerId: id },
      { staff: { some: { membershipId: id } } },
      {
        companies: { some: { assignments: { some: { deliverables: { some: { ownerId: id } } } } } }
      }
    ]
  };
}

/** Events this member may edit: all for owners and admins, otherwise the ones they manage. */
export function editableEvents({ id, role }: MemberScope): Prisma.EventWhereInput {
  return managesWorkspace(role) ? { organizationId } : { organizationId, managerId: id };
}

export function isoDate(value: Date | null) {
  return value?.toISOString().slice(0, 10) ?? null;
}

export function imageUrl(
  event: { id: string; revision: number; images: { kind: string }[] },
  kind: ImageKind
) {
  return event.images.some((image) => image.kind === kind)
    ? '/api/events/' + event.id + '/' + kind + '?v=' + event.revision
    : null;
}

export async function workspaceEvents(
  member: NonNullable<Awaited<ReturnType<typeof activeMembership>>>
): Promise<WorkspaceEvent[]> {
  const db = getPrisma();
  const events = await db.event.findMany({
    where: visibleEvents(member),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      city: true,
      startDate: true,
      endDate: true,
      revision: true,
      managerId: true,
      companies: {
        where: { assignments: { some: { deliverables: { some: { ownerId: member.id } } } } },
        select: { companyId: true },
        take: 1
      },
      images: { select: { kind: true } }
    }
  });
  const grants = new Map<string, Array<(typeof member.grants)[number]['permission']>>();
  for (const grant of member.grants) {
    const permissions = grants.get(grant.eventId) ?? [];
    permissions.push(grant.permission);
    grants.set(grant.eventId, permissions);
  }
  return events
    .map((event) => {
      const canManageWorkspace = managesWorkspace(member.role);
      const canManage = canManageWorkspace || event.managerId === member.id;
      const { id, name, slug, status, city } = event;
      const permissions = grants.get(id) ?? [];
      // Event settings managers keep their existing areas. Company access needs an explicit Sales
      // grant. Anyone assigned a delivery can open Deliverables.
      const canAccessCompanies = canManageWorkspace || permissions.includes('SALES');
      const areas = eventAreasFor(canManage ? 'ADMIN' : member.role, permissions).filter((area) =>
        area === 'attendees'
          ? canManageWorkspace ||
            permissions.includes('ATTENDEES') ||
            permissions.includes('CHECK_IN')
          : canAccessCompanies || !['companies', 'leads', 'deliverables'].includes(area)
      );
      if (event.companies.length && !areas.includes('deliverables')) areas.push('deliverables');
      return {
        id,
        name,
        slug,
        status,
        city,
        canManage,
        startDate: isoDate(event.startDate),
        endDate: isoDate(event.endDate),
        logoUrl: imageUrl(event, 'logo'),
        areas
      };
    })
    .filter((event) => event.areas.length > 0);
}

export function grantEventIds(grants: { eventId: string }[]) {
  return [...new Set(grants.map((grant) => grant.eventId))];
}

export async function allEventIds(tx: Transaction) {
  const events = await tx.event.findMany({ where: { organizationId }, select: { id: true } });
  return events.map((event) => event.id);
}

export async function validateGrants(tx: Transaction, grants: Grant[]): Promise<Grant[]> {
  const eventIds = grantEventIds(grants);
  const count = await tx.event.count({ where: { organizationId, id: { in: eventIds } } });
  if (count !== eventIds.length) throw new OperationError(400, 'Select existing events.');
  const unique = new Map(grants.map((grant) => [grant.eventId + grant.permission, grant]));
  return [...unique.values()];
}

export async function replaceGrants(tx: Transaction, membershipId: string, grants: Grant[]) {
  await tx.eventGrant.deleteMany({ where: { membershipId } });
  if (grants.length)
    await tx.eventGrant.createMany({
      data: grants.map((grant) => ({ ...grant, membershipId }))
    });
}

type AuditData = {
  action: AuditAction;
  actor?: { id: string; name: string };
  targetId?: string;
  targetLabel?: string;
  eventId?: string;
  affectedEventIds?: string[];
  details?: Prisma.InputJsonObject;
};

function auditRow({ actor, ...data }: AuditData) {
  return { ...data, organizationId, actorId: actor?.id, actorName: actor?.name ?? 'System' };
}

export function audit(db: Database, entry: AuditData) {
  return db.auditEntry.create({ data: auditRow(entry) });
}

export function auditMany(db: Database, entries: AuditData[]) {
  return db.auditEntry.createMany({ data: entries.map(auditRow) });
}

export async function auditPage(
  db: Database,
  { action, eventId, after }: { action?: string; eventId?: string; after?: string },
  pageSize = 50
) {
  const where = {
    organizationId,
    action,
    ...(eventId ? { OR: [{ eventId }, { affectedEventIds: { has: eventId } }] } : {})
  };
  const cursorId = recordId.safeParse(after);
  const cursor = cursorId.success
    ? await db.auditEntry.findFirst({
        where: { ...where, id: cursorId.data },
        select: { id: true }
      })
    : null;
  const matches = await db.auditEntry.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    ...(cursor ? { cursor, skip: 1 } : {}),
    take: pageSize + 1
  });
  const rows = matches.slice(0, pageSize);
  return {
    rows,
    hasPrevious: !!cursor,
    nextCursor: matches.length > pageSize ? rows.at(-1)?.id : undefined
  };
}

export async function auditAuth(action: Extract<AuditAction, `auth.${string}`>, userId: string) {
  try {
    const db = getPrisma();
    const member = await activeMembership(db, userId);
    if (member) await audit(db, { action, actor: member.user, targetId: member.id });
  } catch {
    console.error('ExpoOS could not record authentication activity', action);
  }
}
