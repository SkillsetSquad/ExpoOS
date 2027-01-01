'use client';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Field } from '@/features/workspace/components/forms';
import { request, type Person, type Option, type Registration } from './api';
import { SOURCE_OPTIONS } from './labels';

export default function Register({
  person,
  manager,
  events,
  onClose,
  onSaved
}: {
  person?: Person;
  manager?: boolean;
  events: Option[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('Manual');
  const [eventId, setEventId] = useState(events[0]?.id ?? '');
  const [answers, setAnswers] = useState<Registration['answers']>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function updateRow(i: number, changed: Partial<Registration['answers'][number]>) {
    setAnswers((rows) => rows.map((row, at) => (at === i ? { ...row, ...changed } : row)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!person && !firstName.trim()) return setError('First name is required.');
    if (!person && !email.trim()) return setError('Email is required.');
    if (!eventId) return setError('Please select an event.');
    const filled = answers.filter((row) => row.question.trim() || row.answer.trim());
    if (filled.some((row) => !row.question.trim())) return setError('Give each answer a question.');
    setError('');
    setSaving(true);
    try {
      const who = person
        ? { id: person.id, revision: person.revision }
        : { firstName, lastName, email };
      await request('register', { ...who, source, answers: filled }, eventId);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className='overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-lg'>
        <SheetHeader>
          <SheetTitle>{person ? 'Register Attendee' : 'New Registration'}</SheetTitle>
        </SheetHeader>
        <form onSubmit={submit} className='mt-4 flex flex-col gap-4'>
          {person ? (
            <div className='bg-muted rounded-xl px-4 py-3 text-sm'>
              <p className='text-primary font-medium'>
                {person.firstName} {person.lastName}
              </p>
              <p className='text-muted-foreground'>{person.email}</p>
            </div>
          ) : (
            <>
              <p className='text-muted-foreground text-sm'>
                {manager
                  ? 'Create a profile here or use Add from Directory for an existing attendee.'
                  : 'Registering as a new profile. To register an existing attendee, ask an administrator.'}
              </p>
              <Field label='First Name'>
                <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </Field>
              <Field label='Last Name'>
                <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </Field>
              <Field label='Email'>
                <Input type='email' value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
            </>
          )}
          {events.length === 1 && <p>{events[0].name}</p>}
          {events.length > 1 && (
            <Field label='Event'>
              <Select
                options={events.map((event) => ({ value: event.id, label: event.name }))}
                value={eventId}
                onValueChange={setEventId}
              />
            </Field>
          )}
          <Field label='Source'>
            <Select options={SOURCE_OPTIONS} value={source} onValueChange={setSource} />
          </Field>
          <div className='flex flex-col gap-2'>
            <p className='text-sm font-medium'>Custom Answers</p>
            <p className='text-muted-foreground text-xs'>
              Up to 50 answers. A question can have 160 characters and an answer 3,000.
            </p>
            {answers.map((row, i) => (
              <div key={i} className='flex items-start gap-2'>
                <Input
                  aria-label={`Question ${i + 1}`}
                  placeholder='Question'
                  className='min-w-0 flex-1'
                  maxLength={160}
                  value={row.question}
                  onChange={(e) => updateRow(i, { question: e.target.value })}
                />
                <Input
                  aria-label={`Answer ${i + 1}`}
                  placeholder='Answer'
                  className='min-w-0 flex-1'
                  maxLength={3000}
                  value={row.answer}
                  onChange={(e) => updateRow(i, { answer: e.target.value })}
                />
                <button
                  type='button'
                  aria-label={`Remove answer ${i + 1}`}
                  onClick={() => setAnswers((rows) => rows.filter((_, at) => at !== i))}
                  className='text-destructive min-h-11 min-w-11 text-lg leading-none'
                >
                  ×
                </button>
              </div>
            ))}
            <Button
              type='button'
              variant='outline'
              className='self-start'
              disabled={answers.length >= 50}
              onClick={() => setAnswers((rows) => [...rows, { question: '', answer: '' }])}
            >
              + Add Row
            </Button>
          </div>
          {error && (
            <p role='alert' className='text-destructive text-sm'>
              {error}
            </p>
          )}
          <div className='flex justify-end gap-2 pt-2'>
            <Button type='button' variant='outline' onClick={onClose}>
              Cancel
            </Button>
            <Button type='submit' disabled={saving}>
              {saving ? 'Registering…' : 'Register'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
