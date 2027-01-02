'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { textareaClass } from '@/features/tickets/ui-shared';
import { Field } from '@/features/workspace/components/forms';
import {
  compile,
  evaluate,
  type Definition,
  type FormField,
  type Value,
  type Values
} from './definition';

function Control({
  question,
  value,
  change
}: {
  question: FormField;
  value?: Value | null;
  change: (value: Value | null) => void;
}) {
  const id = useId();
  const { type, label, placeholder, help, required, options, validation } = question;
  const hint = [help, required ? 'Required' : undefined].filter(Boolean).join(' · ');
  if (type === 'hidden') return null;
  if (type === 'checkbox')
    return (
      <div>
        <label className='flex min-h-11 items-center gap-2'>
          <input
            type='checkbox'
            checked={value === true}
            onChange={(event) => change(event.target.checked)}
          />
          {label}
          {required ? ' (required)' : ''}
        </label>
        {help && <p className='text-muted-foreground text-sm'>{help}</p>}
      </div>
    );
  if (type === 'radio' || type === 'multiSelect')
    return (
      <fieldset>
        <legend className='font-medium'>{label}</legend>
        {hint && <p className='text-muted-foreground text-sm'>{hint}</p>}
        {options?.map((option) => (
          <label key={option.key} className='flex min-h-11 items-center gap-2'>
            <input
              type={type === 'radio' ? 'radio' : 'checkbox'}
              name={id}
              checked={
                type === 'radio'
                  ? value === option.key
                  : Array.isArray(value) && value.includes(option.key)
              }
              onChange={(event) => {
                if (type === 'radio') return change(option.key);
                const selected = Array.isArray(value) ? value : [];
                change(
                  event.target.checked
                    ? [...selected, option.key]
                    : selected.filter((key) => key !== option.key)
                );
              }}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
    );
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return (
    <Field label={label} hint={hint || undefined}>
      {type === 'longText' ? (
        <textarea
          className={textareaClass}
          maxLength={validation?.maxLength ?? 2000}
          value={text}
          placeholder={placeholder}
          onChange={(event) => change(event.target.value)}
        />
      ) : type === 'date' ? (
        <DatePicker value={text} onValueChange={change} />
      ) : type === 'dropdown' ? (
        <Select
          aria-label={label}
          value={text}
          onValueChange={(key) => change(key || null)}
          options={[
            { value: '', label: placeholder || 'Choose an option' },
            ...(options ?? []).map(({ key, label }) => ({ value: key, label }))
          ]}
        />
      ) : type === 'upload' ? (
        <Input type='file' disabled />
      ) : (
        <Input
          type={
            type === 'phone' ? 'tel' : ['email', 'url', 'number'].includes(type) ? type : 'text'
          }
          step={type === 'number' ? 'any' : undefined}
          placeholder={placeholder}
          value={text}
          maxLength={validation?.maxLength ?? 254}
          onChange={(event) =>
            change(
              type === 'number'
                ? Number.isFinite(event.target.valueAsNumber) && event.target.value !== ''
                  ? event.target.valueAsNumber
                  : null
                : event.target.value
            )
          }
        />
      )}
    </Field>
  );
}

/** Both preview and checkout use the publisher's condition and validation model. */
export function FormRenderer({
  definition,
  values,
  onChange
}: {
  definition: Definition;
  values: Values;
  onChange: (values: Values) => void;
}) {
  const [step, setStep] = useState(0);
  const { ordered } = compile(definition);
  const { visible } = evaluate(ordered, values, false);
  const sections = definition.sections.filter(({ key }) =>
    definition.fields.some((question) => question.section === key && visible.has(question.key))
  );
  const index = Math.min(step, Math.max(0, sections.length - 1));
  const section = sections[index];
  if (!section) return null;
  return (
    <section className='rounded-xl border p-3'>
      <h3 className='text-base font-semibold break-words'>{definition.title}</h3>
      <div className='mt-2 flex items-start justify-between gap-2'>
        <p className='text-sm font-medium break-words' aria-live='polite'>
          {section.title}
        </p>
        {sections.length > 1 && (
          <span className='text-muted-foreground whitespace-nowrap text-sm'>
            Step {index + 1} of {sections.length}
          </span>
        )}
      </div>
      <div className='mt-3 flex flex-col gap-3'>
        {definition.fields
          .filter((question) => question.section === section.key && visible.has(question.key))
          .map((question) => (
            <Control
              key={question.key}
              question={question}
              value={values[question.key]}
              change={(value) => onChange({ ...values, [question.key]: value })}
            />
          ))}
      </div>
      {sections.length > 1 && (
        <div className='mt-3 flex flex-wrap gap-2'>
          <Button
            type='button'
            variant='outline'
            disabled={index === 0}
            onClick={() => setStep(index - 1)}
          >
            Previous
          </Button>
          <Button
            type='button'
            variant='outline'
            disabled={index === sections.length - 1}
            onClick={() => setStep(index + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
