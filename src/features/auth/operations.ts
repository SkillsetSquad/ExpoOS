import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { getPrisma } from '@/server/db/prisma';
import { OperationError, type OperationInput } from '@/server/entrypoint-policy';
import { getAuth, passwordSignInAuth } from './api/data/provider';
import { authorizeInviteSignup } from '@/features/workspace/invitations';
import { ownerMembership } from '@/features/workspace/data';
import { verificationRequired } from '@/features/email/data';
import { appOrigin, appHost } from './config';
import { createFirstOwner } from './owner-signup';

async function account(h: Headers) {
  const required = await verificationRequired();
  const session = await (
    await getAuth(required)
  ).api.getSession({
    headers: h,
    query: { disableCookieCache: true, disableRefresh: true }
  });
  if (!session) return null;
  return getPrisma().user.findFirst({
    where: {
      id: session.user.id,
      disabled: false,
      ...(required
        ? { OR: [{ emailVerified: true }, { memberships: { some: ownerMembership } }] }
        : {})
    },
    select: { id: true, name: true, email: true, emailVerified: true, twoFactorEnabled: true }
  });
}
export const readAccount = cache(async () => account(await headers()));

const authPosts = new Set([
  'first-owner',
  'sign-in/email',
  'sign-up/email',
  'sign-out',
  'request-password-reset',
  'reset-password',
  'change-password',
  'update-user',
  'send-verification-email',
  'revoke-session',
  'revoke-other-sessions',
  'two-factor/enable',
  'two-factor/disable',
  'two-factor/verify-totp',
  'two-factor/verify-backup-code'
]);
const authGets = new Set(['get-session', 'list-sessions', 'verify-email']);
function hostOf(h: Headers) {
  return h.get('host')?.toLowerCase() ?? '';
}

export async function authEndpoint({ request, body }: OperationInput) {
  if (!request || hostOf(request.headers) !== appHost) throw new OperationError(404);
  const url = new URL(request.url);
  const path = url.pathname.slice('/api/auth/'.length);
  if (!(request.method === 'POST' ? authPosts : authGets).has(path)) throw new OperationError(404);
  if (request.method === 'POST' && request.headers.get('origin') !== appOrigin)
    throw new OperationError(403);
  if (path === 'first-owner') return createFirstOwner(body, request.headers);
  if (path === 'sign-up/email') await authorizeInviteSignup(request, body);
  const required = await verificationRequired();
  if (!required && (path === 'send-verification-email' || path === 'verify-email'))
    throw new OperationError(404);
  if (path === 'send-verification-email') {
    const session = await account(request.headers);
    if (
      !session ||
      !body ||
      typeof body !== 'object' ||
      !('email' in body) ||
      body.email !== session.email
    )
      throw new OperationError(403);
  }
  const auth = await (path === 'sign-in/email'
    ? passwordSignInAuth(body, required)
    : getAuth(required));
  return auth.handler(new Request(appOrigin + url.pathname + url.search, request));
}
