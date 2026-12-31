import 'server-only';

import { z } from 'zod';

const scheme = 'Zoho-enczapikey';

function sender() {
  const token = process.env.ZEPTOMAIL_TOKEN?.trim();
  const address = process.env.ZEPTOMAIL_FROM_ADDRESS?.trim();
  const name = process.env.ZEPTOMAIL_FROM_NAME?.trim() || undefined;
  const endpoint = process.env.ZEPTOMAIL_API_URL?.trim() || 'https://api.zeptomail.in/v1.1/email';
  if (!token || !address) return undefined;
  return {
    // ZeptoMail shows the token with its prefix, and people copy it either way.
    authorization: token.startsWith(scheme) ? token : `${scheme} ${token}`,
    from: { address, name },
    endpoint
  };
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Finds this email in ZeptoMail's log. It does not stop ZeptoMail from sending twice. */
  key: string;
  replyTo?: string;
  unsubscribe?: string;
  /** The content is base64. */
  attachments?: { name: string; mime_type: string; content: string }[];
}

const code = z.string().regex(/^\w{1,20}$/);
/** ZeptoMail documents both shapes. Only the code is kept, because the text can name people. */
const refusal = z.union([
  z.object({ error: z.object({ code }) }).transform(({ error }) => error.code),
  z.object({ data: z.object({ error_code: code }) }).transform(({ data }) => data.error_code)
]);

export async function sendEmail(
  email: OutgoingEmail,
  send: typeof fetch = fetch
): Promise<string | undefined> {
  const settings = sender();
  if (!settings) throw new Error('Set ZEPTOMAIL_TOKEN and ZEPTOMAIL_FROM_ADDRESS to send email.');
  const { authorization, from, endpoint } = settings;
  const { to, subject, html, text, key, replyTo, unsubscribe, attachments } = email;
  try {
    const response = await send(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        Authorization: authorization,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [{ email_address: { address: to } }],
        reply_to: replyTo ? [{ address: replyTo }] : undefined,
        subject,
        htmlbody: html,
        textbody: text,
        attachments,
        client_reference: key,
        // Tracking would send private links and clicks through ZeptoMail.
        track_opens: false,
        track_clicks: false,
        mime_headers: unsubscribe ? { 'List-Unsubscribe': `<${unsubscribe}>` } : undefined
      })
    });
    if (response.ok) return undefined;
    const reason = refusal.safeParse(await response.json().catch(() => undefined)).data;
    return `Provider HTTP ${response.status}${reason ? ` ${reason}` : ''}`;
  } catch {
    return 'Email request failed';
  }
}
