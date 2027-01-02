import 'server-only';
import { after } from 'next/server';
import { betterAuth } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import {
  activeMembership,
  activeOwner,
  auditAuth,
  type Transaction
} from '@/features/workspace/data';
import { hasPendingInvitation } from '@/features/workspace/invitations';
import { twoFactor } from 'better-auth/plugins';
import { prismaAdapter } from '@better-auth/prisma-adapter';
import { getPrisma } from '@/server/db/prisma';
import type { PrismaClient } from '@prisma/expoos-client';
import { verificationRequired } from '@/features/email/data';
import { appOrigin, localAuth } from '../../config';
import { sendAuthMail } from './mail';

/** Runs the work once the response has gone, so its duration reveals nothing to the caller. */
async function afterResponse(task: () => Promise<void>) {
  const run = () =>
    task().catch(() => console.error('ExpoOS could not send a password reset email'));
  try {
    after(run);
  } catch {
    // Outside a Next.js request, as in tests, there is no response to wait for.
    await run();
  }
}

type AuthSettings = {
  db: PrismaClient | Transaction;
  secret: string;
  verificationDisabled: boolean;
};

function buildAuth({ db, secret, verificationDisabled }: AuthSettings) {
  return betterAuth({
    appName: 'ExpoOS',
    baseURL: appOrigin,
    secret,
    database: prismaAdapter(db, {
      provider: 'postgresql',
      transaction: '$transaction' in db
    }),
    trustedOrigins: [appOrigin],
    advanced: {
      cookiePrefix: localAuth ? 'expoos' : '__Host-expoos',
      useSecureCookies: !localAuth,
      ipAddress: { ipAddressHeaders: ['x-real-ip'] }
    },
    session: { expiresIn: 604800, updateAge: 86400, cookieCache: { enabled: false } },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 100 },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      requireEmailVerification: !verificationDisabled,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        // Better Auth has already committed the reset. A failed verification write must
        // leave ordinary email verification available without reporting the reset as failed.
        if (!verificationDisabled && !user.emailVerified) {
          try {
            await getPrisma().user.updateMany({
              where: { id: user.id, email: user.email, emailVerified: false },
              data: { emailVerified: true }
            });
          } catch {
            console.error('ExpoOS could not mark the reset email as verified');
          }
        }
        await auditAuth('auth.password_reset', user.id);
      },
      sendResetPassword: ({ user, token }) =>
        afterResponse(async () => {
          // Pending invitees and existing team members can recover and prove their address.
          const invited = !user.emailVerified && (await hasPendingInvitation(user.email));
          if (
            !verificationDisabled &&
            !user.emailVerified &&
            !invited &&
            !(await activeMembership(getPrisma(), user.id))
          )
            return;
          const link = new URL('/sign-in', appOrigin);
          link.searchParams.set('reset', token);
          if (invited) link.searchParams.set('invite', '1');
          await sendAuthMail(user.email, {
            subject: 'Reset your password',
            body: 'Choose a new password for your account. If you did not ask for this, ignore this email.',
            button: 'Set a new password',
            link: link.href
          });
        })
    },
    emailVerification: verificationDisabled
      ? undefined
      : {
          sendOnSignUp: true,
          sendOnSignIn: true,
          autoSignInAfterVerification: false,
          sendVerificationEmail: async ({ user, url }) => {
            await sendAuthMail(user.email, {
              subject: 'Confirm your email',
              body: 'Confirm that this address is yours. If you did not create an account, ignore this email.',
              button: 'Confirm email',
              link: url
            });
          }
        },
    plugins: [
      twoFactor({ issuer: 'ExpoOS' }),
      {
        id: 'expoos-activity',
        hooks: {
          after: [
            {
              matcher: ({ path }) =>
                path === '/sign-in/email' ||
                path === '/two-factor/verify-totp' ||
                path === '/two-factor/verify-backup-code',
              handler: createAuthMiddleware(async (ctx) => {
                // Run after the two-factor plugin clears the temporary password-only session.
                // Confirming authenticator setup can also rotate an already signed-in session.
                const session = ctx.context.newSession;
                if (session && (ctx.path === '/sign-in/email' || !ctx.context.session)) {
                  await auditAuth('auth.signed_in', session.user.id);
                }
              })
            }
          ]
        }
      }
    ],
    telemetry: { enabled: false }
  });
}

let shared: { db: PrismaClient; key: string; auth: ReturnType<typeof buildAuth> } | undefined;

function authSecret() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error('BETTER_AUTH_SECRET must be at least 32 characters');
  return secret;
}

/** The transaction commits the owner membership and the auth session together. */
export function firstOwnerAuth(tx: Transaction) {
  return buildAuth({ db: tx, secret: authSecret(), verificationDisabled: true });
}

/** The regular auth instance follows the installation's email verification setting. */
export async function getAuth(required?: boolean) {
  const settings = {
    db: getPrisma(),
    secret: authSecret(),
    verificationDisabled: !(required ?? (await verificationRequired()))
  };
  const key = [settings.secret, settings.verificationDisabled].join();
  if (shared?.db !== settings.db || shared.key !== key)
    shared = { db: settings.db, key, auth: buildAuth(settings) };
  return shared.auth;
}

export async function passwordSignInAuth(body: unknown, required: boolean) {
  if (
    required &&
    body &&
    typeof body === 'object' &&
    'email' in body &&
    typeof body.email === 'string'
  ) {
    const db = getPrisma();
    const owner = await activeOwner(db, {
      email: body.email.toLowerCase(),
      emailVerified: false,
      disabled: false
    });
    if (owner) return buildAuth({ db, secret: authSecret(), verificationDisabled: true });
  }
  return getAuth(required);
}
