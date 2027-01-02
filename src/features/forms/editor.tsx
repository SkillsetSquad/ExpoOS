'use client';

import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Field } from '@/features/workspace/components/forms';
import {
  choices,
  fieldNames,
  fieldTypes,
  searchable,
  textType,
  type Definition,
  type FormField
} from './definition';

const option = (value: string, label: string) => ({ value, label });
const newKey = (kind: string) => kind + '-' + crypto.randomUUID();
const controlOptions = fieldTypes.map((type) => ({
  ...option(type, fieldNames[type]),
  disabled: type === 'upload'
}));
const blank = '_';
const operations = [
  option('present', 'Has an answer'),
  option('eq', 'Equals'),
  option('neq', 'Does not equal'),
  option('contains', 'Includes'),
  option('gt', 'Greater than'),
  option('lt', 'Less than')
];

function Condition({
  question,
  fields,
  change
}: {
  question: FormField;
  fields: FormField[];
  change: (field: Partial<FormField>) => void;
}) {
  const source = fields.find(({ key }) => key === question.when?.field);
  const when = question.when;
  const validOps = operations.filter(({ value }) => {
    if (value === 'present') return true;
    if (source?.type === 'multiSelect') return value === 'contains';
    if (value === 'contains') return false;
    return ['eq', 'neq'].includes(value) || source?.type === 'number' || source?.type === 'date';
  });
  return (
    <div className='grid gap-3 sm:grid-cols-3'>
      <Field label='Show when'>
        <Select
          value={when?.field ?? blank}
          onValueChange={(field) =>
            change({
              when: field === blank ? undefined : { field, op: 'present' }
            })
          }
          options={[
            option(blank, 'Always'),
            ...fields
              .filter(
                (field) => field.key !== question.key && !['hidden', 'upload'].includes(field.type)
              )
              .map((field) => option(field.key, field.label))
          ]}
        />
      </Field>
      {when && source && (
        <>
          <Field label='Condition'>
            <Select
              options={validOps}
              value={when.op}
              onValueChange={(op) =>
                change({ when: { field: when.field, op: op as typeof when.op } })
              }
            />
          </Field>
          {when.op !== 'present' && (
            <Field label='Compare with'>
              {choices(source.type) || source.type === 'checkbox' ? (
                <Select
                  value={when.value === undefined ? blank : String(when.value)}
                  options={[
                    option(blank, 'Choose an answer'),
                    ...(source.type === 'checkbox'
                      ? [option('true', 'Yes'), option('false', 'No')]
                      : (source.options ?? []).map(({ key, label }) => option(key, label)))
                  ]}
                  onValueChange={(value) =>
                    change({
                      when: {
                        ...when,
                        value:
                          value === blank
                            ? undefined
                            : source.type === 'checkbox'
                              ? value === 'true'
                              : value
                      }
                    })
                  }
                />
              ) : source.type === 'date' ? (
                <DatePicker
                  value={typeof when.value === 'string' ? when.value : ''}
                  onValueChange={(value) => change({ when: { ...when, value } })}
                />
              ) : (
                <Input
                  type={source.type === 'number' ? 'number' : 'text'}
                  value={String(when.value ?? '')}
                  onChange={(event) =>
                    change({
                      when: {
                        ...when,
                        value:
                          source.type === 'number'
                            ? event.target.value !== ''
                              ? event.target.valueAsNumber
                              : undefined
                            : event.target.value
                      }
                    })
                  }
                />
              )}
            </Field>
          )}
        </>
      )}
    </div>
  );
}

function Question({
  value,
  all,
  change,
  remove
}: {
  value: FormField;
  all: Definition;
  change: (field: Partial<FormField>) => void;
  remove: () => void;
}) {
  const { type, label, options = [], validation = {}, key } = value;
  const limits =
    type === 'number'
      ? (['min', 'max'] as const)
      : textType(type)
        ? (['minLength', 'maxLength'] as const)
        : [];
  return (
    <div className='space-y-3'>
      <div className='grid gap-3 sm:grid-cols-3'>
        <Field label='Question label'>
          <Input
            value={label}
            maxLength={160}
            onChange={(event) => change({ label: event.target.value })}
          />
        </Field>
        <Field label='Field type'>
          <Select
            value={type}
            options={controlOptions}
            onValueChange={(value) => {
              const next = value as FormField['type'];
              change({
                type: next,
                validation: undefined,
                hiddenValue: next === 'hidden' ? '' : undefined,
                filterable: false,
                options: choices(next) ? options : undefined,
                required: false
              });
            }}
          />
        </Field>
        <Field label='Section'>
          <Select
            value={value.section}
            onValueChange={(section) => change({ section })}
            options={all.sections.map(({ key, title }) => option(key, title))}
          />
        </Field>
      </div>
      <div className='grid gap-3 sm:grid-cols-2'>
        {type === 'hidden' ? (
          <Field label='Server-assigned value'>
            <Input
              maxLength={160}
              value={value.hiddenValue ?? ''}
              onChange={(event) => change({ hiddenValue: event.target.value })}
            />
          </Field>
        ) : (
          <>
            <Field label='Help text'>
              <Input
                maxLength={400}
                value={value.help ?? ''}
                onChange={(event) => change({ help: event.target.value })}
              />
            </Field>
            {(textType(type) || type === 'dropdown' || type === 'number') && (
              <Field label='Placeholder'>
                <Input
                  maxLength={160}
                  value={value.placeholder ?? ''}
                  onChange={(event) => change({ placeholder: event.target.value })}
                />
              </Field>
            )}
          </>
        )}
      </div>
      {choices(type) && (
        <fieldset className='space-y-2'>
          <legend className='text-sm font-medium'>Answer choices</legend>
          {options.map((item, index) => (
            <div key={item.key} className='flex items-end gap-2'>
              <div className='min-w-0 flex-1'>
                <Field label={'Choice ' + (index + 1)}>
                  <Input
                    maxLength={160}
                    value={item.label}
                    onChange={(event) =>
                      change({
                        options: options.map((choice) =>
                          choice.key === item.key
                            ? { ...choice, label: event.target.value }
                            : choice
                        )
                      })
                    }
                  />
                </Field>
              </div>
              <Button
                variant='outline'
                aria-label={'Remove choice ' + (index + 1)}
                onClick={() =>
                  change({ options: options.filter((choice) => choice.key !== item.key) })
                }
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            variant='outline'
            disabled={options.length >= 30}
            onClick={() =>
              change({
                options: [
                  ...options,
                  { key: newKey('choice'), label: 'Choice ' + (options.length + 1) }
                ]
              })
            }
          >
            Add choice
          </Button>
        </fieldset>
      )}
      {limits.length > 0 && (
        <div className='grid grid-cols-2 gap-3'>
          {limits.map((limit) => (
            <Field
              key={limit}
              label={
                {
                  min: 'Minimum',
                  max: 'Maximum',
                  minLength: 'Minimum length',
                  maxLength: 'Maximum length'
                }[limit]
              }
            >
              <Input
                type='number'
                step={type === 'number' ? 'any' : '1'}
                value={validation[limit] ?? ''}
                onChange={(event) =>
                  change({
                    validation: {
                      ...validation,
                      [limit]: event.target.value !== '' ? event.target.valueAsNumber : undefined
                    }
                  })
                }
              />
            </Field>
          ))}
        </div>
      )}
      <Condition question={value} fields={all.fields} change={change} />
      <div className='flex flex-wrap items-center gap-3'>
        {type !== 'hidden' && (
          <label className='flex min-h-11 items-center gap-2 text-sm'>
            <input
              type='checkbox'
              checked={value.required}
              onChange={(event) => change({ required: event.target.checked })}
            />
            Required
          </label>
        )}
        {searchable(type) && (
          <label className='flex min-h-11 items-center gap-2 text-sm'>
            <input
              type='checkbox'
              checked={value.filterable}
              onChange={(event) => change({ filterable: event.target.checked })}
            />
            Allow filtering by this answer
          </label>
        )}
        <Button
          variant='ghost'
          className='text-destructive'
          onClick={remove}
          aria-label={'Remove question ' + label}
        >
          Remove question
        </Button>
      </div>
      <p className='text-muted-foreground text-xs break-all'>Field key {key}</p>
    </div>
  );
}

function move<T extends { key: string }>(items: T[], from: string, to: string) {
  const next = [...items];
  const start = next.findIndex(({ key }) => key === from);
  const end = next.findIndex(({ key }) => key === to);
  if (start < 0 || end < 0 || start === end) return items;
  const [item] = next.splice(start, 1);
  next.splice(end, 0, item!);
  return next;
}

export function FormEditor({
  draft,
  onChange
}: {
  draft: Definition;
  onChange: (draft: Definition) => void;
}) {
  const dragging = useRef<{ key: string; section?: string } | null>(null);
  const setFields = (fields: FormField[]) => onChange({ ...draft, fields });
  return (
    <div className='space-y-4'>
      <Field label='Form title'>
        <Input
          maxLength={160}
          value={draft.title}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
        />
      </Field>
      {draft.sections.map((section, index) => {
        const questions = draft.fields.filter((question) => question.section === section.key);
        const moveSection = (to: string) =>
          onChange({ ...draft, sections: move(draft.sections, section.key, to) });
        return (
          <section key={section.key} className='space-y-3 rounded-xl border p-3'>
            <div
              className='flex flex-wrap items-end gap-2'
              onDragOver={(event) => {
                if (dragging.current && !dragging.current.section) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                const from = dragging.current;
                if (from && !from.section)
                  onChange({ ...draft, sections: move(draft.sections, from.key, section.key) });
                dragging.current = null;
              }}
            >
              <div className='min-w-0 flex-1'>
                <Field label='Section title'>
                  <Input
                    maxLength={160}
                    value={section.title}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        sections: draft.sections.map((item) =>
                          item.key === section.key ? { ...item, title: event.target.value } : item
                        )
                      })
                    }
                  />
                </Field>
              </div>
              <span
                draggable
                className='text-muted-foreground cursor-grab px-2 py-3 text-sm'
                onDragStart={() => {
                  dragging.current = { key: section.key };
                }}
                onDragEnd={() => {
                  dragging.current = null;
                }}
              >
                Drag section
              </span>
              <Button
                variant='outline'
                disabled={index === 0}
                onClick={() => moveSection(draft.sections[index - 1]!.key)}
              >
                Move section up
              </Button>
              <Button
                variant='outline'
                disabled={index === draft.sections.length - 1}
                onClick={() => moveSection(draft.sections[index + 1]!.key)}
              >
                Move section down
              </Button>
              {draft.sections.length > 1 && !questions.length && (
                <Button
                  variant='ghost'
                  onClick={() =>
                    onChange({
                      ...draft,
                      sections: draft.sections.filter((item) => item.key !== section.key)
                    })
                  }
                >
                  Remove empty section
                </Button>
              )}
            </div>
            {questions.map((question, index) => (
              <div
                key={question.key}
                className='space-y-3 rounded-lg border p-3'
                onDragOver={(event) => {
                  if (dragging.current?.section === section.key) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const from = dragging.current;
                  if (from?.section === section.key)
                    setFields(move(draft.fields, from.key, question.key));
                  dragging.current = null;
                }}
              >
                <div className='flex flex-wrap items-center gap-2'>
                  <span
                    draggable
                    className='text-muted-foreground cursor-grab px-2 py-3 text-sm'
                    onDragStart={() => {
                      dragging.current = { key: question.key, section: section.key };
                    }}
                    onDragEnd={() => {
                      dragging.current = null;
                    }}
                  >
                    Drag question
                  </span>
                  <Button
                    variant='outline'
                    disabled={index === 0}
                    onClick={() =>
                      setFields(move(draft.fields, question.key, questions[index - 1]!.key))
                    }
                  >
                    Move question up
                  </Button>
                  <Button
                    variant='outline'
                    disabled={index === questions.length - 1}
                    onClick={() =>
                      setFields(move(draft.fields, question.key, questions[index + 1]!.key))
                    }
                  >
                    Move question down
                  </Button>
                </div>
                <Question
                  value={question}
                  all={draft}
                  change={(field) =>
                    setFields(
                      draft.fields.map((item) =>
                        item.key === question.key ? { ...item, ...field } : item
                      )
                    )
                  }
                  remove={() => setFields(draft.fields.filter(({ key }) => key !== question.key))}
                />
              </div>
            ))}
            <Button
              variant='outline'
              disabled={draft.fields.length >= 40}
              onClick={() =>
                setFields([
                  ...draft.fields,
                  {
                    key: newKey('field'),
                    section: section.key,
                    type: 'shortText',
                    label: 'New question',
                    required: false,
                    filterable: false
                  }
                ])
              }
            >
              Add question
            </Button>
          </section>
        );
      })}
      <Button
        variant='outline'
        disabled={draft.sections.length >= 10}
        onClick={() =>
          onChange({
            ...draft,
            sections: [...draft.sections, { key: newKey('section'), title: 'New section' }]
          })
        }
      >
        Add section
      </Button>
    </div>
  );
}
