import 'server-only';
import { randomUUID } from 'node:crypto';
import { sendEmail } from './send-email';

export async function sendAuthMail(
  to: string,
  {
    subject,
    body,
    button,
    link,
    key = 'account-email/' + randomUUID()
  }: { subject: string; body: string; button: string; link: string; key?: string }
) {
  const href = link.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const failure = await sendEmail({
    to,
    subject,
    html: `<h1>ExpoOS</h1><p>${body}</p><a href="${href}">${button}</a>`,
    text: body + '\n\n' + link,
    key
  });
  if (failure) throw new Error('Mail delivery request failed');
}
