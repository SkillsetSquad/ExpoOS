import 'server-only';
import { sendEmail } from '@/features/email/delivery';

export async function sendAuthMail(
  to: string,
  { subject, body, button, link }: { subject: string; body: string; button: string; link: string }
) {
  const href = link.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  await sendEmail({
    to,
    subject,
    html: `<h1>ExpoOS</h1><p>${body}</p><a href="${href}">${button}</a>`,
    text: body + '\n\n' + link
  });
}
