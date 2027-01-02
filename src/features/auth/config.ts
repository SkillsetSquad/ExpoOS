import 'server-only';

const configured =
  process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3521';
const url = new URL(configured);
export const localAuth = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
if ((!localAuth && url.protocol !== 'https:') || url.origin !== configured.replace(/\/$/, ''))
  throw new Error('Invalid Better Auth origin');
export const appOrigin = url.origin;
export const appHost = url.host;
