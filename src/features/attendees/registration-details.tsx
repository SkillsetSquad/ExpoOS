import type { Fields, Registration } from './api';
import { FIELD_LABELS } from './labels';

function show(value: Fields[keyof typeof FIELD_LABELS]) {
  if (typeof value === 'boolean') return value ? 'Given' : 'Not given';
  return Array.isArray(value) ? value.join(', ') : value;
}

/** What was recorded when someone registered. Later profile edits leave it unchanged. */
export function RegistrationDetails({
  snapshot = {},
  answers = []
}: {
  snapshot?: Partial<Fields>;
  answers?: Registration['answers'];
}) {
  const rows = (Object.keys(FIELD_LABELS) as (keyof typeof FIELD_LABELS)[]).flatMap((key) => {
    const value = snapshot[key];
    const text = value === undefined ? '' : show(value);
    return text ? [{ label: FIELD_LABELS[key], text }] : [];
  });
  return (
    <div className='space-y-2 text-xs'>
      <div className='bg-muted rounded-xl p-2'>
        <p className='mb-1 font-medium'>Details at registration</p>
        {rows.map((row) => (
          <p key={row.label} className='break-words'>
            <span className='text-muted-foreground'>{row.label}:</span> {row.text}
          </p>
        ))}
      </div>
      {answers.length > 0 && (
        <div className='bg-muted rounded-xl p-2'>
          <p className='mb-1 font-medium'>Answers</p>
          {answers.map((a, i) => (
            <p key={i} className='break-words'>
              <span className='text-muted-foreground'>{a.question}:</span> {a.answer}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
