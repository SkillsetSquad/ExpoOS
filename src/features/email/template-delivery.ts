import 'server-only';

import { organizationId } from '@/features/workspace/model';
import { getPrisma } from '@/server/db/prisma';
import { sendEmail } from './delivery';
import { recipientValues, renderTemplate, TemplateError } from './template-render';
import { emailTemplates, type TemplateKind } from './templates';

type Recipient = { to: string; name?: string; actionUrl?: string };

export async function renderOutgoingEmail(kind: TemplateKind, recipient: Recipient) {
  const organization = await getPrisma().organization.findUnique({
    where: { id: organizationId },
    select: {
      name: true,
      emailTemplates: { where: { kind }, select: { subject: true, html: true } }
    }
  });

  const saved = organization?.emailTemplates[0];
  const delivery = {
    values: recipientValues(recipient.to, recipient.name, organization?.name ?? ''),
    actionUrl: recipient.actionUrl
  };
  let template;
  if (saved && saved.subject !== null && saved.html !== null) {
    try {
      template = renderTemplate(kind, { subject: saved.subject, html: saved.html }, delivery);
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error;
      console.warn('ExpoOS is using the default for an invalid email template', kind);
    }
  }
  const { subject, html, text } = template ?? renderTemplate(kind, emailTemplates[kind], delivery);
  return { to: recipient.to, subject, html, text };
}

export async function sendTemplateEmail(kind: TemplateKind, recipient: Recipient) {
  await sendEmail(await renderOutgoingEmail(kind, recipient));
}
