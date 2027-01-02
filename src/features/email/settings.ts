import 'server-only';

import { z } from 'zod';
import { audit, workspaceTransaction, type Transaction } from '@/features/workspace/data';
import { organizationId, type AuditAction } from '@/features/workspace/model';
import { emailAddress, input } from '@/features/workspace/validation';
import { OperationError } from '@/server/entrypoint-policy';
import { decryptSmtpPassword, encryptSmtpPassword, readEmailSettings } from './data';
import { configuredTransport } from './delivery';
import { renderOutgoingEmail } from './template-delivery';
import { confirmEmailPassword, limitEmailRequests, requireEmailOwner } from './settings-access';
import { isSmtpHostname, SmtpError, runSmtp } from './smtp';

const secured = z.object({
  revision: z.int().nonnegative(),
  currentPassword: z.string().min(1, 'Enter your current password.').max(128)
});

function noControls(value: string) {
  return Array.from(value).every((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  });
}

const smtpDetails = secured.extend({
  hostname: z.string().trim().toLowerCase().refine(isSmtpHostname, 'Enter a public SMTP hostname.'),
  port: z.enum(['465', '587']),
  username: z.string().trim().min(1).max(320).refine(noControls, 'Enter a valid SMTP username.'),
  password: z.string().max(2048),
  fromAddress: emailAddress,
  fromName: z.string().trim().max(100).refine(noControls, 'Enter a valid sender name.')
});

async function begin(userId: string, revision: number, purpose?: 'test') {
  return workspaceTransaction(async (tx) => {
    const user = await requireEmailOwner(tx, userId);
    const settings = await currentSettings(tx, revision);
    await limitEmailRequests(tx, purpose);
    return { user, settings };
  });
}

async function currentSettings(db: Transaction, revision: number) {
  const settings = await readEmailSettings(db);
  if ((settings?.revision ?? 0) !== revision)
    throw new OperationError(409, 'Email settings changed. Reload the page and try again.');
  return settings;
}

type Patch = {
  hostname?: string | null;
  port?: number | null;
  username?: string | null;
  passwordEncrypted?: string | null;
  fromAddress?: string | null;
  fromName?: string | null;
  verificationRequired?: boolean;
};

async function writeSettings(tx: Transaction, data: Patch) {
  await tx.emailSettings.upsert({
    where: { organizationId },
    create: { organizationId, revision: 1, ...data },
    update: { ...data, revision: { increment: 1 } }
  });
}

async function changeSettings(
  userId: string,
  revision: number,
  action: AuditAction,
  change: (
    tx: Transaction,
    settings: Awaited<ReturnType<typeof readEmailSettings>>
  ) => Promise<void>
) {
  return workspaceTransaction(async (tx) => {
    const user = await requireEmailOwner(tx, userId);
    const settings = await currentSettings(tx, revision);
    await change(tx, settings);
    await audit(tx, { action, actor: user });
  });
}

async function smtpRequest(
  settings: Parameters<typeof runSmtp>[0],
  message?: Parameters<typeof runSmtp>[1]
) {
  try {
    await runSmtp(settings, message);
  } catch (error) {
    if (error instanceof SmtpError) throw new OperationError(400, error.message);
    throw new OperationError(503, 'Outgoing email is currently unavailable.');
  }
}

export async function saveSmtp(userId: string, headers: Headers, body: unknown) {
  const submitted = input(smtpDetails.strict(), body);
  const { revision, currentPassword, hostname, username, fromAddress, fromName } = submitted;
  const port = submitted.port === '465' ? 465 : 587;
  const { settings } = await begin(userId, revision);
  await confirmEmailPassword(headers, currentPassword);
  let password = submitted.password;
  if (!password) {
    if (
      !settings?.passwordEncrypted ||
      settings.hostname !== hostname ||
      settings.port !== port ||
      settings.username !== username
    )
      throw new OperationError(400, 'Enter the SMTP password for this server and username.');
    try {
      password = decryptSmtpPassword(settings.passwordEncrypted);
    } catch {
      throw new OperationError(400, 'Enter the SMTP password again.');
    }
  }
  const sender = { hostname, port, username, fromAddress, fromName: fromName || null } as const;
  await smtpRequest({ ...sender, password });
  await changeSettings(userId, revision, 'email.configured', (tx) =>
    writeSettings(tx, { ...sender, passwordEncrypted: encryptSmtpPassword(password) })
  );
}

export async function disconnectSmtp(userId: string, headers: Headers, body: unknown) {
  const { revision, currentPassword } = input(secured.strict(), body);
  await begin(userId, revision);
  await confirmEmailPassword(headers, currentPassword);
  await changeSettings(userId, revision, 'email.disconnected', (tx) =>
    writeSettings(tx, {
      hostname: null,
      port: null,
      username: null,
      passwordEncrypted: null,
      fromAddress: null,
      fromName: null
    })
  );
}

export async function testSmtp(userId: string, body: unknown) {
  const { revision } = input(secured.pick({ revision: true }).strict(), body);
  const { settings, user } = await begin(userId, revision, 'test');
  let smtp;
  try {
    smtp = configuredTransport(settings);
  } catch {
    throw new OperationError(400, 'Enter and save the SMTP password again.');
  }
  if (!smtp) throw new OperationError(409, 'Save your SMTP settings first.');
  await smtpRequest(
    smtp,
    await renderOutgoingEmail('smtp-test', { to: user.email, name: user.name })
  );
}

export async function changeVerification(userId: string, headers: Headers, body: unknown) {
  const { revision, currentPassword, verificationRequired } = input(
    secured.extend({ verificationRequired: z.boolean() }).strict(),
    body
  );
  const { settings } = await begin(userId, revision);
  await confirmEmailPassword(headers, currentPassword);
  if ((settings?.verificationRequired ?? true) === verificationRequired) return;
  await changeSettings(
    userId,
    revision,
    verificationRequired ? 'email.verification_required' : 'email.verification_optional',
    async (tx, saved) => {
      if (verificationRequired) {
        try {
          if (!configuredTransport(saved)) throw new Error('Unconfigured SMTP.');
        } catch {
          throw new OperationError(
            409,
            'Save working SMTP settings before requiring verification.'
          );
        }
      }
      await writeSettings(tx, { verificationRequired });
      if (verificationRequired) {
        await tx.session.deleteMany({
          where: {
            user: {
              emailVerified: false,
              memberships: { none: { organizationId, role: 'OWNER', removedAt: null } }
            }
          }
        });
      }
    }
  );
}
