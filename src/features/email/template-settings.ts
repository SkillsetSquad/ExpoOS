import 'server-only';

import { z } from 'zod';
import { audit, workspaceTransaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { input } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import { confirmEmailPassword, limitEmailRequests, requireEmailOwner } from './settings-access';
import { normalizeTemplateSource, renderTemplate, TemplateError } from './template-render';
import { emailTemplates, templateKinds, type TemplateView } from './templates';

const kindSchema = z.object({ kind: z.enum(templateKinds) });
const sourceSchema = kindSchema.extend({ html: z.string().max(24_000) });
const draftSchema = sourceSchema.extend({ subject: z.string().max(200) });
const credentials = {
  revision: z.int().nonnegative(),
  currentPassword: z.string().min(1, 'Enter your current password.').max(128)
};

export async function emailTemplateViews(userId: string): Promise<TemplateView[]> {
  const db = getPrisma();
  await requireEmailOwner(db, userId);
  const settings = await db.emailTemplate.findMany({ where: { organizationId } });
  return templateKinds.map((kind) => {
    const saved = settings.find((item) => item.kind === kind);
    const defaults = emailTemplates[kind];
    let draft = { subject: defaults.subject, html: defaults.html };
    const custom = !!saved && saved.subject !== null && saved.html !== null;
    if (saved?.subject != null && saved.html != null) {
      try {
        draft = renderTemplate(kind, { subject: saved.subject, html: saved.html }).draft;
      } catch (error) {
        if (!(error instanceof TemplateError)) throw error;
      }
    }
    return { kind, ...draft, custom, revision: saved?.revision ?? 0 };
  });
}

function validateTemplate<T>(validate: () => T) {
  try {
    return validate();
  } catch (error) {
    if (error instanceof TemplateError) throw new OperationError(400, error.message);
    throw error;
  }
}

export async function prepareVisualTemplate(userId: string, body: unknown) {
  await requireEmailOwner(getPrisma(), userId);
  const { kind, html } = input(sourceSchema.strict(), body);
  return { html: validateTemplate(() => normalizeTemplateSource(kind, html)) };
}

export async function previewEmailTemplate(userId: string, body: unknown) {
  await requireEmailOwner(getPrisma(), userId);
  const { kind, subject, html } = input(draftSchema.strict(), body);
  return validateTemplate(() => renderTemplate(kind, { subject, html }));
}

export async function updateEmailTemplate(
  userId: string,
  headers: Headers,
  body: unknown,
  restore = false
) {
  const values = restore
    ? { ...input(kindSchema.extend(credentials).strict(), body), subject: null, html: null }
    : input(draftSchema.extend(credentials).strict(), body);
  const { kind, revision, currentPassword } = values;
  await workspaceTransaction(async (tx) => {
    await requireEmailOwner(tx, userId);
    await limitEmailRequests(tx);
  });
  await confirmEmailPassword(headers, currentPassword);
  const draft =
    values.subject === null
      ? { subject: null, html: null }
      : validateTemplate(
          () =>
            renderTemplate(kind, {
              subject: values.subject,
              html: values.html
            }).draft
        );

  return workspaceTransaction(async (tx) => {
    const actor = await requireEmailOwner(tx, userId);
    const where = { organizationId_kind: { organizationId, kind } };
    const saved = await tx.emailTemplate.findUnique({ where });
    if ((saved?.revision ?? 0) !== revision)
      throw new OperationError(
        409,
        'This template changed. Reload the page before making another change.'
      );

    const next = await tx.emailTemplate.upsert({
      where,
      create: { organizationId, kind, ...draft },
      update: { ...draft, revision: { increment: 1 } }
    });
    const defaults = emailTemplates[kind];
    await audit(tx, {
      action: restore ? 'email.template_restored' : 'email.template_saved',
      actor,
      targetId: kind,
      targetLabel: defaults.label
    });
    return {
      kind,
      revision: next.revision,
      subject: next.subject ?? defaults.subject,
      html: next.html ?? defaults.html,
      custom: next.subject !== null
    } satisfies TemplateView;
  });
}
