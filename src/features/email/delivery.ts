import 'server-only';

import { decryptSmtpPassword, readEmailSettings } from './data';
import { runSmtp } from './smtp';

export function configuredTransport(settings: Awaited<ReturnType<typeof readEmailSettings>>) {
  if (
    !settings?.hostname ||
    (settings.port !== 465 && settings.port !== 587) ||
    !settings.username ||
    !settings.passwordEncrypted ||
    !settings.fromAddress
  )
    return null;
  return {
    hostname: settings.hostname,
    port: settings.port,
    username: settings.username,
    password: decryptSmtpPassword(settings.passwordEncrypted),
    fromAddress: settings.fromAddress,
    fromName: settings.fromName
  } as const;
}

export async function sendEmail(message: NonNullable<Parameters<typeof runSmtp>[1]>) {
  const smtp = configuredTransport(await readEmailSettings());
  if (!smtp) throw new Error('Outgoing email is unavailable.');
  await runSmtp(smtp, message);
}
