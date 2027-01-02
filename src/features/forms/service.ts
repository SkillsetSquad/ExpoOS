import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Form, Prisma } from '@prisma/expoos-client';
import { conflict, invalid, missing } from '@/features/attendees/common';
import { requireTicketPermission, ticketAccess } from '@/features/tickets/access';
import {
  activeHolds,
  capacityNow,
  capacityTransaction,
  lockCapacity
} from '@/features/tickets/capacity';
import { offerFreedPlaces } from '@/features/tickets/waitlist';
import {
  activeMembership,
  audit,
  workspaceSnapshot,
  type Transaction
} from '@/features/workspace/data';
import { managesWorkspace, organizationId } from '@/features/workspace/model';
import { apiPrincipal } from '@/server/api-principal';
import { input, recordId } from '@/features/workspace/validation';
import {
  answersInput,
  compile,
  defaultDefinition,
  definition,
  evaluate,
  type Definition
} from './definition';
import { readDefinition } from './pins';

const title = z.string().trim().min(1).max(160);
const revision = z.number().int().nonnegative();
const requestId = z.uuid();
const pageSize = 25;
const status = z.enum(['active', 'draft', 'archived']);
const listInput = z.strictObject({
  after: recordId.optional(),
  status: status.optional(),
  ticketTypeId: recordId.optional()
});
const createInput = z.strictObject({
  title,
  requestId,
  templateId: recordId.optional()
});
const draftInput = z.strictObject({ definition, revision, requestId });
const publishInput = z.strictObject({ ticketTypeId: recordId.optional(), revision, requestId });
const duplicateInput = z.strictObject({ title, revision, requestId });
const archiveInput = z.strictObject({ reason: title, revision, requestId });
const withdrawInput = archiveInput.extend({ versionId: recordId });
const previewInput = z.strictObject({ answers: answersInput.optional() });

type Scope = { eventId: string | null; organizationId: number };
type Actor = { id: string; name: string };

function digest(value: unknown): string {
  const json = JSON.stringify(value, (_, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(
      Object.entries(item).toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    );
  });
  return createHash('sha256').update(json).digest('hex');
}

async function access(tx: Transaction, userId: string, eventId: string | null) {
  if (eventId) {
    const { canConfigure, directory, event, actor } = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(canConfigure);
    return {
      scope: { eventId, organizationId: event.organizationId },
      actor,
      canUseTemplates: directory
    };
  }
  if (apiPrincipal(userId)?.eventOnly) return missing();
  const member = await activeMembership(tx, userId);
  if (!member) return missing();
  requireTicketPermission(managesWorkspace(member.role));
  return { scope: { eventId: null, organizationId }, actor: member.user, canUseTemplates: true };
}

function projection(row: Form) {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    archived: !!row.archivedAt,
    definition: row.draft as Definition
  };
}

async function findForm(tx: Transaction, scope: Scope, id: string) {
  return (await tx.form.findFirst({ where: { ...scope, id } })) ?? missing();
}

async function ticketScope(tx: Transaction, eventId: string, ticketId: string) {
  return (
    (await tx.ticketType.findFirst({
      where: { eventId, id: ticketId, control: { not: 'ARCHIVED' } },
      select: { id: true }
    })) ?? missing()
  );
}

async function record(
  tx: Transaction,
  scope: Scope,
  actor: Actor,
  id: string,
  change: string,
  reason?: string
) {
  await audit(tx, {
    action: 'form.changed',
    actor,
    targetId: id,
    eventId: scope.eventId ?? undefined,
    details: { change, ...(reason ? { reason } : {}) }
  });
}

function newForm(tx: Transaction, scope: Scope, draft: Definition) {
  return tx.form.create({ data: { ...scope, title: draft.title, draft } });
}

/** One page of the forms, or organization templates, in a scope the caller may already see. */
async function formList(tx: Transaction, scope: Scope, data: z.output<typeof listInput>) {
  const { eventId } = scope;
  if (data.ticketTypeId) {
    if (!eventId) return invalid('Templates do not have a ticket binding.');
    await ticketScope(tx, eventId, data.ticketTypeId);
  }
  const where: Prisma.FormWhereInput = {
    ...scope,
    ...(data.status === 'archived'
      ? { archivedAt: { not: null } }
      : data.status
        ? { archivedAt: null }
        : {}),
    ...(data.ticketTypeId || data.status === 'active'
      ? {
          versions: {
            some: { bindings: { some: data.ticketTypeId ? { ticketId: data.ticketTypeId } : {} } }
          }
        }
      : data.status === 'draft' && eventId
        ? { versions: { none: { bindings: { some: {} } } } }
        : {})
  };
  if (
    data.after &&
    !(await tx.form.findFirst({ where: { ...where, id: data.after }, select: { id: true } }))
  )
    return invalid('The page cursor is unavailable for these filters.');
  const rows = await tx.form.findMany({
    where,
    take: pageSize + 1,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    ...(data.after ? { cursor: { id: data.after }, skip: 1 } : {}),
    include: {
      versions: {
        where: { bindings: { some: {} } },
        select: {
          bindings: { select: { ticketId: true } },
          version: true
        }
      }
    }
  });
  const items = rows.slice(0, pageSize).map((row) => ({
    id: row.id,
    title: row.title,
    revision: row.revision,
    archived: !!row.archivedAt,
    bindings: row.versions.flatMap((version) =>
      version.bindings.map(({ ticketId }) => ({
        ticketTypeId: ticketId,
        version: version.version
      }))
    )
  }));
  return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
}

export function listForms(userId: string, eventId: string | null, query: unknown) {
  const data = input(listInput, query);
  return workspaceSnapshot(async (tx) =>
    formList(tx, (await access(tx, userId, eventId)).scope, data)
  );
}

/** Everything the dashboard page shows, or null for someone who may not configure forms. */
export function formsPage(userId: string, eventId: string) {
  return workspaceSnapshot(async (tx) => {
    const { canConfigure, directory, event } = await ticketAccess(tx, userId, eventId);
    if (!canConfigure) return null;
    const { organizationId } = event;
    return {
      event: { id: eventId, name: event.name },
      tickets: await tx.ticketType.findMany({
        where: { eventId, control: { not: 'ARCHIVED' } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true }
      }),
      forms: await formList(tx, { eventId, organizationId }, {}),
      templates: directory ? await formList(tx, { eventId: null, organizationId }, {}) : null
    };
  });
}

export function getForm(userId: string, eventId: string | null, id: string) {
  return workspaceSnapshot(async (tx) => {
    const { scope } = await access(tx, userId, eventId);
    return projection(await findForm(tx, scope, id));
  });
}

const versionView = (row: {
  id: string;
  version: number;
  schemaHash: string;
  publishedAt: Date;
  withdrawnAt: Date | null;
}) => ({
  id: row.id,
  version: row.version,
  schemaHash: row.schemaHash,
  publishedAt: row.publishedAt.toISOString(),
  withdrawn: !!row.withdrawnAt
});

export function formVersions(userId: string, eventId: string, formId: string, query: unknown) {
  const { after } = input(z.strictObject({ after: recordId.optional() }), query);
  return workspaceSnapshot(async (tx) => {
    const { scope } = await access(tx, userId, eventId);
    await findForm(tx, scope, formId);
    if (
      after &&
      !(await tx.formVersion.findFirst({
        where: { formId, eventId, id: after },
        select: { id: true }
      }))
    )
      return invalid('The page cursor is unavailable for this form.');
    const rows = await tx.formVersion.findMany({
      where: { formId, eventId },
      orderBy: { version: 'desc' },
      take: pageSize + 1,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      include: {
        fields: { orderBy: { position: 'asc' } },
        bindings: { select: { ticketId: true } }
      }
    });
    const items = rows.slice(0, pageSize).map((row) => ({
      ...versionView(row),
      definition: readDefinition(row),
      bindings: row.bindings.map(({ ticketId }) => ticketId)
    }));
    return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
  });
}

export function previewForm(userId: string, eventId: string, id: string, body: unknown) {
  const { answers } = input(previewInput, body);
  return workspaceSnapshot(async (tx) => {
    const { scope } = await access(tx, userId, eventId);
    const form = await findForm(tx, scope, id);
    const { ordered, issues } = compile(form.draft as Definition);
    const result = evaluate(ordered, answers ?? {}, answers !== undefined);
    return { visible: [...result.visible], fieldErrors: [...issues, ...result.issues] };
  });
}

const commands = {
  create: createInput,
  draft: draftInput,
  publish: publishInput,
  duplicate: duplicateInput,
  archive: archiveInput,
  withdraw: withdrawInput
};
type Command = keyof typeof commands;
type CommandData = z.output<(typeof commands)[Command]>;

async function perform(
  tx: Transaction,
  scope: Scope,
  actor: Actor,
  op: Command,
  id: string | null,
  body: unknown
) {
  if (op === 'create') {
    const data = input(createInput, body);
    if (!scope.eventId && data.templateId) invalid('Duplicate an existing template by its ID.');
    const template = data.templateId
      ? await findForm(tx, { ...scope, eventId: null }, data.templateId)
      : null;
    if (template?.archivedAt) conflict('This template was archived.');
    const form = await newForm(
      tx,
      scope,
      template
        ? { ...(template.draft as Definition), title: data.title }
        : defaultDefinition(data.title)
    );
    await record(
      tx,
      scope,
      actor,
      form.id,
      template ? 'Created form from template' : 'Created draft'
    );
    return projection(form);
  }

  const form = await findForm(tx, scope, id ?? missing());
  const data = input<CommandData>(commands[op], body);
  if (!('revision' in data) || data.revision !== form.revision) conflict();
  if (form.archivedAt && op !== 'duplicate' && op !== 'withdraw')
    conflict('This form is archived.');
  if (op === 'duplicate') {
    const { title } = input(duplicateInput, body);
    const copy = await newForm(tx, scope, { ...(form.draft as Definition), title });
    await record(tx, scope, actor, copy.id, 'Duplicated draft');
    return projection(copy);
  }
  const revisionChange = { increment: 1 };
  if (op === 'draft') {
    const { definition: draft } = input(draftInput, body);
    const updated = await tx.form.update({
      where: { id: form.id },
      data: { title: draft.title, draft, revision: revisionChange }
    });
    await record(tx, scope, actor, form.id, 'Saved draft');
    return projection(updated);
  }
  if (op === 'archive') {
    const { reason } = input(archiveInput, body);
    await tx.formBinding.deleteMany({ where: { version: { formId: form.id } } });
    const updated = await tx.form.update({
      where: { id: form.id },
      data: { archivedAt: new Date(), revision: revisionChange }
    });
    await record(tx, scope, actor, form.id, 'Archived form', reason);
    return projection(updated);
  }

  const eventId = scope.eventId ?? invalid('Templates cannot be published.');
  if (op === 'withdraw') {
    const { versionId, reason } = input(withdrawInput, body);
    const row =
      (await tx.formVersion.findFirst({ where: { id: versionId, formId: form.id, eventId } })) ??
      missing();
    if (row.withdrawnAt) conflict('This version was already withdrawn.');
    const now = await capacityNow(tx);
    await tx.formBinding.deleteMany({ where: { eventId, versionId } });
    const version = await tx.formVersion.update({
      where: { id: row.id },
      data: { withdrawnAt: now }
    });
    const affected = { eventId, ...activeHolds(now), formPins: { some: { versionId } } };
    await tx.waitlistEntry.updateMany({
      where: { eventId, state: 'OFFERED', offerHold: affected },
      data: { state: 'CANCELLED', tokenDigest: null, revision: { increment: 1 } }
    });
    await tx.ticketHold.updateMany({
      where: affected,
      data: { releasedAt: now }
    });
    await tx.form.update({ where: { id: form.id }, data: { revision: revisionChange } });
    await record(tx, scope, actor, row.id, 'Withdrew published version', reason);
    return { ...versionView(version), revision: form.revision + 1 };
  }

  const { ticketTypeId } = input(publishInput, body);
  if (ticketTypeId) await ticketScope(tx, eventId, ticketTypeId);
  const draft = form.draft as Definition;
  const { issues } = compile(draft);
  if (issues.length) invalid(issues[0]!.message);
  if (!draft.fields.length) invalid('Add at least one question before publishing.');
  const last = await tx.formVersion.findFirst({
    where: { formId: form.id },
    orderBy: { version: 'desc' }
  });
  const bindingScope = ticketTypeId ?? '@event';
  const row = await tx.formVersion.create({
    data: {
      eventId,
      formId: form.id,
      version: (last?.version ?? 0) + 1,
      publishedBy: actor.id,
      title: draft.title,
      schemaHash: digest(draft),
      sections: draft.sections,
      fields: {
        create: draft.fields.map((question, position) => ({
          logicalKey: question.key,
          sectionKey: question.section,
          position,
          definition: question
        }))
      }
    }
  });
  await tx.formBinding.upsert({
    where: { eventId_scope: { eventId, scope: bindingScope } },
    update: { versionId: row.id },
    create: { eventId, scope: bindingScope, ticketId: ticketTypeId, versionId: row.id }
  });
  await tx.form.update({ where: { id: form.id }, data: { revision: revisionChange } });
  await record(tx, scope, actor, row.id, 'Published form');
  return { ...versionView(row), revision: form.revision + 1 };
}

export function updateForm(
  userId: string,
  eventId: string | null,
  operation: string,
  id: string | null,
  body: unknown
) {
  if (!Object.hasOwn(commands, operation)) return missing();
  const op = operation as Command;
  const data = input<CommandData>(commands[op], body);
  if ((!eventId || ('templateId' in data && data.templateId)) && apiPrincipal(userId)?.eventOnly)
    return missing();
  return capacityTransaction(async (tx) => {
    const before = await access(tx, userId, eventId);
    if (eventId) await lockCapacity(tx, eventId);
    else
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${before.scope.organizationId} FOR UPDATE`;
    const { scope, actor, canUseTemplates } = await access(tx, userId, eventId);
    if ('templateId' in data && data.templateId) requireTicketPermission(canUseTemplates);
    const key = {
      scope: eventId ?? '@organization:' + scope.organizationId,
      actorId: actor.id,
      requestId: data.requestId
    };
    const fingerprint = digest({ op, id, data });
    const prior = await tx.formCommand.findUnique({ where: { scope_actorId_requestId: key } });
    if (prior) {
      if (fingerprint !== prior.digest) conflict('This request ID was already used.');
      return prior.result;
    }
    const result = await perform(tx, scope, actor, op, id, data);
    if (op === 'withdraw' && eventId) {
      const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
      await offerFreedPlaces(tx, event);
    }
    await tx.formCommand.create({ data: { ...key, digest: fingerprint, result } });
    return result;
  });
}
