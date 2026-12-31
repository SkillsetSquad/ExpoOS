import 'server-only';
import { betterAuth } from 'better-auth';
import { twoFactor } from 'better-auth/plugins';
import { prismaAdapter } from '@better-auth/prisma-adapter';
import { getPrisma } from '@/server/db/prisma';
import { appOrigin, requireVerifiedEmail, localAuth } from '../../config';
import { sendAuthMail } from './mail';

export function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error('BETTER_AUTH_SECRET must be at least 32 characters');
  return betterAuth({
    appName: 'ExpoOS',
    baseURL: appOrigin,
    secret,
    database: prismaAdapter(getPrisma(), { provider: 'postgresql', transaction: true }),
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
      requireEmailVerification: requireVerifiedEmail,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        if (!user.emailVerified) return;
        const link = new URL('/sign-in', appOrigin);
        link.searchParams.set('reset', token);
        await sendAuthMail(user.email, {
          subject: 'Reset your password',
          body: 'Choose a new password for your account. If you did not ask for this, ignore this email.',
          button: 'Set a new password',
          link: link.href
        });
      }
    },
    emailVerification: {
      sendOnSignUp: requireVerifiedEmail,
      sendOnSignIn: requireVerifiedEmail,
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
    plugins: [twoFactor({ issuer: 'ExpoOS' })],
    telemetry: { enabled: false }
  });
}
