import 'server-only';
import { z } from 'zod';
import type { Prisma, TicketHold } from '@prisma/expoos-client';
import type { Registration } from '@/features/attendees/api';
import { conflict, invalid, type Actor } from '@/features/attendees/common';
import { audit, type Transaction } from '@/features/workspace/data';
import { recordId } from '@/features/workspace/validation';
import {
  answersInput,
  compile,
  displayAnswer,
  evaluate,
  type Definition,
  type FormField,
  type Value,
  type Values,
  type VersionAnswers
} from './definition';

export const versionAnswers = z
  .array(z.strictObject({ versionId: recordId, values: answersInput }))
  .max(2);

export async function pinForms(tx: Transaction, hold: TicketHold) {
  const bindings = await tx.formBinding.findMany({
    where: { eventId: hold.eventId, OR: [{ ticketId: null }, { ticketId: hold.ticketId }] },
    select: { scope: true, versionId: true }
  });
  if (bindings.length)
    await tx.formPin.createMany({
      data: bindings.map((row) => ({ ...row, eventId: hold.eventId, holdId: hold.id }))
    });
}

const immutableFields = { fields: { orderBy: { position: 'asc' } } } as const;
type StoredVersion = Prisma.FormVersionGetPayload<{ include: typeof immutableFields }>;

export function readDefinition(version: StoredVersion): Definition {
  return {
    title: version.title,
    sections: version.sections as Definition['sections'],
    fields: version.fields.map((field) => field.definition as FormField)
  };
}

async function pinned(tx: Transaction, hold: Pick<TicketHold, 'id' | 'eventId'>) {
  return tx.formPin.findMany({
    where: { holdId: hold.id, eventId: hold.eventId },
    include: { version: { include: immutableFields } },
    orderBy: { scope: 'asc' }
  });
}

export type PinnedForm = { versionId: string; definition: Definition };

export async function heldForms(tx: Transaction, hold: TicketHold): Promise<PinnedForm[]> {
  return (await pinned(tx, hold)).map(({ version }) => {
    if (version.withdrawnAt) conflict('The registration questions were withdrawn. Reserve again.');
    const definition = readDefinition(version);
    definition.fields = definition.fields.filter((question) => question.type !== 'hidden');
    return { versionId: version.id, definition };
  });
}

export async function validateHeldForms(
  tx: Transaction,
  hold: TicketHold,
  answers: VersionAnswers[] = []
) {
  const pins = await pinned(tx, hold);
  const provided = new Map(answers.map(({ versionId, values }) => [versionId, values]));
  if (
    provided.size !== answers.length ||
    answers.some(({ versionId }) => !pins.some((pin) => pin.versionId === versionId))
  )
    invalid('An answer does not belong to this reservation.');
  return pins.map(({ version }) => {
    if (version.withdrawnAt) conflict('The registration questions were withdrawn. Reserve again.');
    const definition = readDefinition(version);
    const { ordered, issues } = compile(definition);
    if (issues.length) conflict('This form version is unavailable.');
    const result = evaluate(ordered, provided.get(version.id) ?? {}, true);
    if (result.issues.length) invalid(result.issues[0]!.message);
    return { versionId: version.id, questions: definition.fields, values: result.accepted };
  });
}

type Validated = Awaited<ReturnType<typeof validateHeldForms>>;

function indexAnswer(question: FormField, value: Value) {
  return (Array.isArray(value) ? value : [value]).map((entry, ordinal) => ({
    fieldKey: question.key,
    ordinal,
    ...(typeof entry === 'number'
      ? { number: entry }
      : typeof entry === 'boolean'
        ? { flag: entry }
        : question.type === 'date'
          ? { date: new Date(entry + 'T00:00:00Z') }
          : { text: entry })
  }));
}

/** The rows a submission shows on its registration. Server values stay off it. */
function readable(questions: FormField[], values: Values) {
  return questions.flatMap((question) => {
    const value = values[question.key];
    return value === undefined || value === null || question.type === 'hidden'
      ? []
      : [{ question: question.label, answer: displayAnswer(question, value) }];
  });
}

/** Keeps versioned data and the legacy human-readable registration projection in one transaction. */
export async function saveHeldForms(
  tx: Transaction,
  actor: Actor,
  eventId: string,
  registrationId: string,
  validated: Validated
) {
  if (!validated.length) return;
  const added: Registration['answers'] = [];
  const replaced: Registration['answers'] = [];
  for (const { versionId, questions, values } of validated) {
    // A registration outlives a voided ticket, so the same version can be answered again.
    const earlier = await tx.formSubmission.findUnique({
      where: { registrationId_versionId: { registrationId, versionId } },
      select: { id: true, answers: true }
    });
    if (earlier) {
      replaced.push(...readable(questions, earlier.answers as Values));
      await tx.formSubmission.delete({ where: { id: earlier.id } });
    }
    added.push(...readable(questions, values));
    const submission = await tx.formSubmission.create({
      data: { eventId, registrationId, versionId, answers: values }
    });
    const rows = questions.flatMap((question) => {
      const value = values[question.key];
      return value !== undefined && question.filterable ? indexAnswer(question, value) : [];
    });
    if (rows.length)
      await tx.answerIndex.createMany({
        data: rows.map((row) => ({ ...row, eventId, submissionId: submission.id }))
      });
  }
  const previous = await tx.attendeeRegistration.findUniqueOrThrow({
    where: { eventId_id: { eventId, id: registrationId } },
    select: { answers: true }
  });
  const answers = Array.isArray(previous.answers)
    ? [...(previous.answers as Registration['answers'])]
    : [];
  for (const row of replaced) {
    const at = answers.findIndex(
      ({ question, answer }) => question === row.question && answer === row.answer
    );
    if (at >= 0) answers.splice(at, 1);
  }
  await tx.attendeeRegistration.update({
    where: { eventId_id: { eventId, id: registrationId } },
    data: { answers: [...answers, ...added] }
  });
  await audit(tx, {
    action: 'form.submitted',
    actor,
    eventId,
    targetId: registrationId,
    details: { versions: validated.map((row) => row.versionId) }
  });
}
