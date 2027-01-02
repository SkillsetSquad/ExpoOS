import 'server-only';

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { getPrisma } from '@/server/db/prisma';
import type { Database } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';

const keyContext = 'expoos/smtp-password/v1';

function encryptionKey() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('The server secret is unavailable.');
  return Buffer.from(hkdfSync('sha256', secret, '', keyContext, 32));
}

export function encryptSmtpPassword(password: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const encrypted = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  return ['v1', nonce, cipher.getAuthTag(), encrypted]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

export function decryptSmtpPassword(value: string) {
  const [version, nonce, tag, encrypted, extra] = value.split('.');
  if (version !== 'v1' || !nonce || !tag || !encrypted || extra !== undefined)
    throw new Error('Invalid credential envelope.');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(nonce, 'base64url'),
    {
      authTagLength: 16
    }
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64url')),
    decipher.final()
  ]).toString('utf8');
}

const where = { organizationId };

export async function verificationRequired(db: Database = getPrisma()) {
  const settings = await db.emailSettings.findUnique({
    where,
    select: { verificationRequired: true }
  });
  return settings?.verificationRequired ?? true;
}

export function readEmailSettings(db: Database = getPrisma()) {
  return db.emailSettings.findUnique({ where });
}

export async function emailSettingsView() {
  const settings = await readEmailSettings();
  return {
    revision: settings?.revision ?? 0,
    verificationRequired: settings?.verificationRequired ?? true,
    configured: Boolean(settings?.passwordEncrypted),
    hostname: settings?.hostname ?? '',
    port: settings?.port === 465 ? ('465' as const) : ('587' as const),
    username: settings?.username ?? '',
    fromAddress: settings?.fromAddress ?? '',
    fromName: settings?.fromName ?? ''
  };
}
