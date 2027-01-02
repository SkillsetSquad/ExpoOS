import { z } from 'zod';

export const fieldTypes = [
  'shortText',
  'longText',
  'email',
  'phone',
  'number',
  'dropdown',
  'radio',
  'multiSelect',
  'checkbox',
  'date',
  'url',
  'upload',
  'hidden'
] as const;
export const fieldNames: Record<(typeof fieldTypes)[number], string> = {
  shortText: 'Short text',
  longText: 'Long text',
  email: 'Email',
  phone: 'Phone',
  number: 'Number',
  dropdown: 'Dropdown',
  radio: 'Radio buttons',
  multiSelect: 'Multiple choice',
  checkbox: 'Checkbox',
  date: 'Date',
  url: 'URL',
  upload: 'File upload',
  hidden: 'Hidden value'
};
const key = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,63}$/)
  .refine((value) => !Object.hasOwn(Object.prototype, value) && value !== 'prototype');
const label = z
  .string()
  .trim()
  .min(1, 'Give the form, and every section, question and choice, a name.')
  .max(160);
const scalar = z.union([z.string().max(2000), z.number(), z.boolean()]);
export const answersInput = z
  .record(key, z.union([scalar, z.array(z.string().max(64)).max(30), z.null()]))
  .refine((values) => Object.keys(values).length <= 40, 'Too many answers.');
const condition = z.strictObject({
  field: key,
  op: z.enum(['present', 'eq', 'neq', 'contains', 'gt', 'lt']),
  value: scalar.optional()
});
const field = z.strictObject({
  key,
  section: key,
  type: z.enum(fieldTypes),
  label,
  required: z.boolean().default(false),
  filterable: z.boolean().default(false),
  placeholder: z.string().max(160).optional(),
  help: z.string().max(400).optional(),
  options: z.array(z.strictObject({ key, label })).max(30).optional(),
  validation: z
    .strictObject({
      min: z.number().optional(),
      max: z.number().optional(),
      minLength: z.number().int().min(0).max(2000).optional(),
      maxLength: z.number().int().min(1).max(2000).optional()
    })
    .optional(),
  when: condition.optional(),
  hiddenValue: z.string().max(160).optional()
});

export const definition = z.strictObject({
  title: label,
  sections: z
    .array(z.strictObject({ key, title: label }))
    .min(1)
    .max(10),
  fields: z.array(field).max(40)
});
export type Definition = z.infer<typeof definition>;
export type FormField = Definition['fields'][number];
export type Value = NonNullable<z.infer<typeof answersInput>[string]>;
export type Values = Record<string, Value | null>;
export type VersionAnswers = { versionId: string; values: Values };
export type Issue = { key: string; message: string };
export const choices = (type: FormField['type']) =>
  type === 'dropdown' || type === 'radio' || type === 'multiSelect';
export const searchable = (type: FormField['type']) =>
  ['dropdown', 'radio', 'multiSelect', 'number', 'date', 'checkbox'].includes(type);
export const textType = (type: FormField['type']) =>
  ['shortText', 'longText', 'email', 'phone', 'url'].includes(type);

export const defaultDefinition = (title = 'Registration questions'): Definition => ({
  title,
  sections: [{ key: 'questions', title: 'Questions' }],
  fields: []
});

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-'))
    return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function compatible(source: FormField, rule: NonNullable<FormField['when']>) {
  if (rule.op === 'present') return rule.value === undefined;
  if (source.type === 'multiSelect')
    return rule.op === 'contains' && source.options?.some((option) => option.key === rule.value);
  if (rule.op === 'contains') return false;
  if (rule.op === 'gt' || rule.op === 'lt')
    return (
      (source.type === 'number' && typeof rule.value === 'number') ||
      (source.type === 'date' && isDate(rule.value))
    );
  if (choices(source.type)) return source.options?.some((option) => option.key === rule.value);
  if (source.type === 'checkbox') return typeof rule.value === 'boolean';
  if (source.type === 'number') return typeof rule.value === 'number';
  if (source.type === 'date') return isDate(rule.value);
  return typeof rule.value === 'string';
}

/** Resolve dependencies independently of their visual order, then check every constraint. */
export function compile(draft: Definition) {
  const byKey = new Map(draft.fields.map((question) => [question.key, question]));
  const sections = new Set(draft.sections.map((section) => section.key));
  const issues: Issue[] = [];
  const ordered: FormField[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const problem = (question: FormField, message: string) =>
    issues.push({ key: question.key, message });
  if (byKey.size !== draft.fields.length || sections.size !== draft.sections.length)
    issues.push({ key: '', message: 'Field and section keys must be unique.' });

  function visit(question: FormField) {
    if (state.get(question.key) === 'done') return;
    if (state.get(question.key) === 'visiting') {
      problem(question, question.label + ' has a circular visibility rule.');
      return;
    }
    state.set(question.key, 'visiting');
    if (question.when) {
      const source = byKey.get(question.when.field);
      if (
        !source ||
        ['upload', 'hidden'].includes(source.type) ||
        !compatible(source, question.when)
      )
        problem(question, question.label + ' has an invalid visibility rule.');
      if (source) visit(source);
    }
    state.set(question.key, 'done');
    ordered.push(question);
  }

  for (const question of draft.fields) {
    const { type, label, options, validation, hiddenValue } = question;
    if (!sections.has(question.section)) problem(question, label + ' needs an existing section.');
    if (type === 'upload')
      problem(question, 'File upload publication is pending scanner and privacy approval.');
    if (choices(type)) {
      if (!options?.length || new Set(options.map((option) => option.key)).size !== options.length)
        problem(question, label + ' needs choices with unique keys.');
    } else if (options?.length) problem(question, label + ' does not support choices.');
    if (question.filterable && !searchable(type))
      problem(question, label + ' cannot be indexed for filtering.');
    if (type === 'hidden' ? !hiddenValue?.trim() : hiddenValue !== undefined)
      problem(question, label + ' has an invalid server value.');
    if (validation) {
      const { min, max, minLength, maxLength } = validation;
      if (
        ((min !== undefined || max !== undefined) && type !== 'number') ||
        ((minLength !== undefined || maxLength !== undefined) && !textType(type)) ||
        (min ?? -Infinity) > (max ?? Infinity) ||
        (minLength ?? 0) > (maxLength ?? 2000)
      )
        problem(question, label + ' has incompatible validation limits.');
    }
    visit(question);
  }
  return { ordered, issues };
}

function matches(value: Value | undefined, rule: NonNullable<FormField['when']>) {
  if (value === undefined) return false;
  switch (rule.op) {
    case 'present':
      return true;
    case 'eq':
      return value === rule.value;
    case 'neq':
      return value !== rule.value;
    case 'contains':
      return Array.isArray(value) && value.includes(String(rule.value));
    case 'gt':
    case 'lt':
      if (typeof value === 'number' && typeof rule.value === 'number')
        return rule.op === 'gt' ? value > rule.value : value < rule.value;
      if (typeof value === 'string' && typeof rule.value === 'string')
        return rule.op === 'gt' ? value > rule.value : value < rule.value;
      return false;
  }
}

function valid(question: FormField, value: Value): boolean {
  const { type, validation, options } = question;
  if (type === 'upload') return false;
  if (type === 'checkbox') return typeof value === 'boolean' && (!question.required || value);
  if (type === 'number')
    return (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= (validation?.min ?? -Infinity) &&
      value <= (validation?.max ?? Infinity)
    );
  if (type === 'multiSelect')
    return (
      Array.isArray(value) &&
      new Set(value).size === value.length &&
      value.every((entry) => options?.some((option) => option.key === entry))
    );
  if (typeof value !== 'string') return false;
  if (choices(type)) return !!options?.some((option) => option.key === value);
  if (type === 'date') return isDate(value);
  if (
    value.length < (validation?.minLength ?? 1) ||
    value.length > (validation?.maxLength ?? (type === 'longText' ? 2000 : 254))
  )
    return false;
  if (type === 'email') return z.email().safeParse(value).success;
  if (type === 'phone')
    return /^\+?[\d(). -]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''));
  if (type === 'url') return /^https?:\/\//i.test(value) && z.url().safeParse(value).success;
  return true;
}

export function evaluate(ordered: FormField[], values: Values, check: boolean) {
  const accepted: Record<string, Value> = Object.create(null);
  const visible = new Set<string>();
  const issues: Issue[] = [];
  const known = new Set(ordered.map((question) => question.key));
  if (check && Object.keys(values).some((key) => !known.has(key)))
    issues.push({ key: '', message: 'An answer does not belong to this form version.' });
  for (const question of ordered) {
    const { key, label, type, required, when } = question;
    if (when && !matches(accepted[when.field], when)) continue;
    if (type === 'hidden') {
      if (question.hiddenValue !== undefined) accepted[key] = question.hiddenValue;
      continue;
    }
    visible.add(key);
    const input = Object.hasOwn(values, key) ? values[key] : undefined;
    const value = typeof input === 'string' ? input.trim() : input;
    if (
      value === undefined ||
      value === null ||
      value === '' ||
      (Array.isArray(value) && !value.length)
    ) {
      if (check && required) issues.push({ key, message: label + ' is required.' });
    } else if (valid(question, value)) {
      accepted[key] = value;
    } else if (check) {
      issues.push({
        key,
        message:
          type === 'checkbox' && required && value === false
            ? label + ' is required.'
            : 'Enter a valid answer for ' + label + '.'
      });
    }
  }
  return { accepted, visible, issues };
}

export function displayAnswer(question: FormField, value: Value) {
  const choiceLabel = (key: string) =>
    question.options?.find((option) => option.key === key)?.label ?? key;
  if (Array.isArray(value)) return value.map(choiceLabel).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return choices(question.type) ? choiceLabel(String(value)) : String(value);
}
