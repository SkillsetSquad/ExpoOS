import 'server-only';

function readBooleanFlag(name: string) {
  const value = process.env[name];
  if (value && value !== 'true' && value !== 'false') throw new Error('Invalid ' + name);
  return value === 'true';
}

export function emailVerificationDisabled() {
  return readBooleanFlag('AUTH_DISABLE_EMAIL_VERIFICATION');
}

/** True when this account has proven its address, or when proof is switched off. */
export function emailVerified(user: { emailVerified: boolean }) {
  return emailVerificationDisabled() || user.emailVerified;
}

const configured =
  process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3521';
const url = new URL(configured);
export const localAuth = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
if ((!localAuth && url.protocol !== 'https:') || url.origin !== configured.replace(/\/$/, ''))
  throw new Error('Invalid Better Auth origin');
export const appOrigin = url.origin;
export const appHost = url.host;
