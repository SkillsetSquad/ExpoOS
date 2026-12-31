export function authenticatorKey(uri: string) {
  const url = new URL(uri);
  const secret = url.searchParams.get('secret');
  if (url.protocol !== 'otpauth:' || url.hostname !== 'totp' || !secret)
    throw new Error('Invalid authenticator setup');
  return secret;
}
