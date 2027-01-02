import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/expoos-client';
import { invalid, missing } from '@/features/attendees/common';
import { requireTicketPermission, ticketAccess } from '@/features/tickets/access';
import { audit, workspaceTransaction } from '@/features/workspace/data';
import { input, recordId } from '@/features/workspace/validation';
import { choices, evaluate, type FormField } from './definition';

const queryInput = z.strictObject({
  versionId: recordId,
  field: z.string().max(64),
  op: z.enum(['eq', 'gt', 'lt']).default('eq'),
  value: z.string().trim().min(1).max(64),
  after: recordId.optional()
});

export function filterAnswers(userId: string, eventId: string, raw: unknown) {
  const query = input(queryInput, raw);
  return workspaceTransaction(async (tx) => {
    const { actor, canIssue } = await ticketAccess(tx, userId, eventId);
    requireTicketPermission(canIssue);
    const stored = await tx.formField.findFirst({
      where: { versionId: query.versionId, logicalKey: query.field, version: { eventId } }
    });
    if (!stored) return missing();
    const question = stored.definition as FormField;
    if (!question.filterable) return missing();
    const { type } = question;
    if (query.op !== 'eq' && type !== 'date' && type !== 'number')
      invalid('Select an equality filter.');
    if (type === 'number' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(query.value))
      invalid('Enter a number.');

    const value =
      type === 'number'
        ? Number(query.value)
        : type === 'checkbox' && ['true', 'false'].includes(query.value)
          ? query.value === 'true'
          : type === 'multiSelect'
            ? [query.value]
            : query.value;
    const unbounded = { ...question, required: false, validation: undefined, when: undefined };
    if (evaluate([unbounded], { [question.key]: value }, true).issues.length)
      invalid('Enter a valid value for this field.');

    const compare = query.op === 'eq' ? 'equals' : query.op;
    const condition: Prisma.AnswerIndexWhereInput =
      type === 'number'
        ? { number: { [compare]: value as number } }
        : type === 'date'
          ? { date: { [compare]: new Date(query.value + 'T00:00:00Z') } }
          : type === 'checkbox'
            ? { flag: value as boolean }
            : choices(type)
              ? { text: query.value }
              : missing();
    const where: Prisma.FormSubmissionWhereInput = {
      eventId,
      versionId: query.versionId,
      index: { some: { eventId, fieldKey: question.key, ...condition } }
    };
    if (
      query.after &&
      !(await tx.formSubmission.findFirst({
        where: { ...where, id: query.after },
        select: { id: true }
      }))
    )
      invalid('The page cursor is unavailable for these filters.');
    const rows = await tx.formSubmission.findMany({
      where,
      take: 26,
      orderBy: [{ validatedAt: 'desc' }, { id: 'desc' }],
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      select: { id: true, registrationId: true }
    });
    await audit(tx, {
      action: 'form.answers-viewed',
      actor,
      eventId,
      targetId: query.versionId,
      details: { field: question.key, count: Math.min(rows.length, 25) }
    });
    const items = rows.slice(0, 25);
    return { items, nextCursor: rows.length > 25 ? items.at(-1)!.id : null };
  });
}
