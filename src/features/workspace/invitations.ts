import 'server-only';

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { appOrigin, localAuth } from '@/features/auth/config';
import { verificationRequired } from '@/features/email/data';
import { sendAuthMail } from '@/features/auth/api/data/mail';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import {
  activeMembership,
  allEventIds,
  audit,
  auditMany,
  grantEventIds,
  replaceGrants,
  requireManager,
  revokeDeliveryOwnership,
  validateGrants,
  workspaceTransaction,
  type Transaction
} from './data';
import { canManageRole, organizationId, type DeliveryState, type InvitationStatus } from './model';
import { emailAddress, input, invitationToken, inviteSchema } from './validation';

export const inviteCookieName = localAuth ? 'expoos-invitation' : '__Host-expoos-invitation';
export const pendingInvitation = { acceptedAt: null, revokedAt: null };
const tokenLifetime = 7 * 24 * 60 * 60 * 1000;
const deliveryTimeout = 25_000;
const sendWindow = 60 * 60 * 1000;
const sendsPerWindow = 5;

type Actor = { id: string; name: string };
type SendAttempt = { delivery: 'SENDING' | 'SENT' | 'UNCONFIRMED' | 'BROWSER'; attemptedAt: Date };
export type Delivery = { id: string; email: string; token: string; tokenDigest: string };

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function newInvitationLink() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenDigest: digest(token), expiresAt: new Date(Date.now() + tokenLifetime) };
}

export function invitationCookie(token: string, maxAge = 3600) {
  return (
    inviteCookieName +
    '=' +
    token +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    maxAge +
    (localAuth ? '' : '; Secure')
  );
}

export function tokenFromRequest(request: Request) {
  const prefix = inviteCookieName + '=';
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

export async function readInvitation(token?: string) {
  if (!token || !invitationToken.safeParse(token).success) return null;
  return getPrisma().invitation.findUnique({
    where: { tokenDigest: digest(token), organizationId, role: { not: 'OWNER' } },
    select: {
      email: true,
      expiresAt: true,
      acceptedAt: true,
      acceptedById: true,
      revokedAt: true,
      organization: { select: { name: true } }
    }
  });
}

export function invitationStatus(invitation: {
  revokedAt: Date | null;
  acceptedAt: Date | null;
  expiresAt: Date;
}): InvitationStatus {
  if (invitation.revokedAt) return 'revoked';
  if (invitation.acceptedAt) return 'accepted';
  if (invitation.expiresAt <= new Date()) return 'expired';
  return 'pending';
}

export function deliveryState({ delivery, attemptedAt }: SendAttempt): DeliveryState {
  if (delivery === 'SENT') return 'sent';
  if (delivery === 'BROWSER') return 'browser';
  const inFlight = delivery === 'SENDING' && Date.now() - attemptedAt.getTime() < deliveryTimeout;
  return inFlight ? 'sending' : 'unconfirmed';
}

export async function hasPendingInvitation(email: string) {
  const invite = await getPrisma().invitation.findFirst({
    where: {
      organizationId,
      email: email.trim().toLowerCase(),
      role: { not: 'OWNER' },
      ...pendingInvitation,
      expiresAt: { gt: new Date() }
    },
    select: { id: true }
  });
  return Boolean(invite);
}

export async function authorizeInviteSignup(request: Request, body: unknown) {
  const token = tokenFromRequest(request);
  const submitted = z.object({ email: emailAddress }).safeParse(body);
  if (!token || !submitted.success)
    throw new OperationError(403, 'Open a team invitation to create an account.');
  const invite = await readInvitation(token);
  if (!invite || invitationStatus(invite) !== 'pending' || submitted.data.email !== invite.email) {
    throw new OperationError(403, 'Open a valid invitation for this email address.');
  }
}

export async function deliverInvitation({ id, email, token, tokenDigest }: Delivery) {
  let delivery: 'SENT' | 'UNCONFIRMED' = 'UNCONFIRMED';
  try {
    await sendAuthMail(email, {
      subject: 'You’re invited to ExpoOS',
      body: 'You’ve been invited to join an ExpoOS team. This invitation expires in seven days.',
      button: 'Open invitation',
      link: appOrigin + '/invite#' + token
    });
    delivery = 'SENT';
  } catch {
    // Unconfigured mail and ambiguous delivery both allow a manual resend.
  }
  await getPrisma().invitation.updateMany({ where: { id, tokenDigest }, data: { delivery } });
  return { delivery };
}

/** Caps how much invitation mail managers can direct at one address. */
async function countSend(tx: Transaction, email: string) {
  const key = 'invitation/' + email;
  const now = Date.now();
  const current = await tx.rateLimit.findUnique({ where: { key } });
  // lastRequest holds the start of the current window.
  const open = current && now - Number(current.lastRequest) < sendWindow;
  if (open && current.count >= sendsPerWindow)
    throw new OperationError(429, 'Too many invitations to this address. Try again in an hour.');
  await tx.rateLimit.upsert({
    where: { key },
    create: { id: randomUUID(), key, count: 1, lastRequest: now },
    update: open ? { count: { increment: 1 } } : { count: 1, lastRequest: now }
  });
}

function invitationGrants(tx: Transaction, invitationIds: string[]) {
  return tx.inviteGrant.findMany({
    where: { invitationId: { in: invitationIds } },
    select: { invitationId: true, eventId: true }
  });
}

/** Revokes in a fixed number of queries, so a long list cannot outlast the transaction. */
export async function revokeInvitations(
  tx: Transaction,
  invites: { id: string; email: string }[],
  actor?: Actor
) {
  if (!invites.length) return;
  const ids = invites.map((invite) => invite.id);
  await tx.invitation.updateMany({ where: { id: { in: ids } }, data: { revokedAt: new Date() } });
  const grants = await invitationGrants(tx, ids);
  await auditMany(
    tx,
    invites.map((invite) => ({
      action: 'invitation.revoked' as const,
      actor,
      targetId: invite.id,
      targetLabel: invite.email,
      affectedEventIds: grantEventIds(grants.filter((grant) => grant.invitationId === invite.id))
    }))
  );
}

export async function replaceInvitationLink(
  tx: Transaction,
  invite: { id: string; email: string } & SendAttempt,
  actor?: Actor
): Promise<Delivery> {
  if (deliveryState(invite) === 'sending')
    throw new OperationError(409, 'A send is in progress. Try again shortly.');
  const { token, ...link } = newInvitationLink();
  await tx.invitation.update({
    where: { id: invite.id },
    data: {
      ...link,
      attemptedAt: new Date(),
      delivery: 'SENDING',
      lastIssuedById: actor?.id ?? null
    }
  });
  await audit(tx, {
    action: 'invitation.resent',
    actor,
    targetId: invite.id,
    targetLabel: invite.email,
    affectedEventIds: grantEventIds(await invitationGrants(tx, [invite.id]))
  });
  return { id: invite.id, email: invite.email, token, tokenDigest: link.tokenDigest };
}

export async function createInvitation(userId: string, body: unknown) {
  const { role, grants, email } = input(inviteSchema, body);
  const { token, ...link } = newInvitationLink();
  const invite = await workspaceTransaction(async (tx) => {
    const manager = await requireManager(tx, userId);
    if (!canManageRole(manager.role, role)) throw new OperationError(403);
    const existing = await tx.membership.findFirst({
      where: {
        organizationId,
        removedAt: null,
        user: { email: { equals: email, mode: 'insensitive' } }
      }
    });
    if (existing) throw new OperationError(409, 'This account is already on the team.');
    const current = await tx.invitation.findFirst({
      where: { organizationId, email, ...pendingInvitation }
    });
    if (current) {
      if (current.role !== 'STAFF' || current.expiresAt > new Date()) {
        throw new OperationError(
          409,
          'An invitation already exists. Resend or revoke it from Team.'
        );
      }
      await revokeInvitations(tx, [current], manager.user);
    }
    await countSend(tx, email);
    const validGrants = await validateGrants(tx, grants);
    const created = await tx.invitation.create({
      data: {
        organizationId,
        email,
        role,
        ...link,
        invitedById: manager.userId,
        grants: { createMany: { data: validGrants } }
      }
    });
    await audit(tx, {
      action: 'invitation.created',
      actor: manager.user,
      targetId: created.id,
      targetLabel: email,
      affectedEventIds: grantEventIds(validGrants),
      details: { role, grants: validGrants }
    });
    return created;
  });
  return deliverInvitation({ ...invite, token });
}

export async function manageInvitation(userId: string, id: string, action: 'resend' | 'revoke') {
  const send = await workspaceTransaction(async (tx) => {
    const manager = await requireManager(tx, userId);
    const invite = await tx.invitation.findFirst({
      where: { id, organizationId, ...pendingInvitation }
    });
    if (!invite) throw new OperationError(404);
    if (!canManageRole(manager.role, invite.role)) throw new OperationError(403);
    if (action === 'revoke') return void (await revokeInvitations(tx, [invite], manager.user));
    await countSend(tx, invite.email);
    return replaceInvitationLink(tx, invite, manager.user);
  });
  return send ? deliverInvitation(send) : { revoked: true };
}

export async function acceptInvitation(userId: string, token: string | undefined) {
  if (!token || !invitationToken.safeParse(token).success)
    throw new OperationError(400, 'Open your email invitation.');
  const tokenDigest = digest(token);
  return workspaceTransaction(async (tx) => {
    const invite = await tx.invitation.findUnique({
      where: { tokenDigest, organizationId },
      include: { grants: { select: { eventId: true, permission: true } } }
    });
    if (!invite) throw new OperationError(404, 'Open the latest invitation email.');
    const user = await tx.user.findFirst({
      where: { id: userId, disabled: false },
      select: { id: true, name: true, email: true, emailVerified: true }
    });
    if (!user || user.email.trim().toLowerCase() !== invite.email) {
      throw new OperationError(403, 'Sign in with the email address on this invitation.');
    }
    if (!user.emailVerified && (await verificationRequired(tx)))
      throw new OperationError(403, 'Verify your email address before accepting.');
    const status = invitationStatus(invite);
    if (status !== 'pending') {
      if (
        status === 'accepted' &&
        invite.acceptedById === user.id &&
        (await activeMembership(tx, user.id))
      )
        return;
      throw new OperationError(409, 'This invitation is ' + status + '. Ask for a new invitation.');
    }
    const existing = await activeMembership(tx, user.id);
    if (existing) throw new OperationError(409, 'This account is already on the team.');
    if (invite.role === 'OWNER')
      throw new OperationError(409, 'This owner invitation is no longer valid.');
    const previous = await tx.membership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { id: true }
    });
    if (previous) await revokeDeliveryOwnership(tx, previous.id);
    const membership = await tx.membership.upsert({
      where: { organizationId_userId: { organizationId, userId } },
      create: { organizationId, userId, role: invite.role },
      update: { role: invite.role, removedAt: null, revision: { increment: 1 } }
    });
    await replaceGrants(tx, membership.id, invite.grants);
    await tx.invitation.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date(), acceptedById: user.id }
    });
    await audit(tx, {
      action: 'invitation.accepted',
      actor: user,
      targetId: invite.id,
      targetLabel: invite.email,
      affectedEventIds: grantEventIds(invite.grants)
    });
    await audit(tx, {
      action: 'membership.created',
      actor: user,
      targetId: membership.id,
      targetLabel: user.name,
      affectedEventIds:
        invite.role === 'STAFF' ? grantEventIds(invite.grants) : await allEventIds(tx),
      details: { role: invite.role, grants: invite.grants }
    });
  });
}
