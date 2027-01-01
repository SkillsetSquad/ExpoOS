'use client';
import Image from 'next/image';
import { useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { request, type Person } from './api';

const FIELDS: { key: keyof Person; label: string }[] = [
  { key: 'photo', label: 'Photo' },
  { key: 'firstName', label: 'First Name' },
  { key: 'lastName', label: 'Last Name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'country', label: 'Country' },
  { key: 'state', label: 'State' },
  { key: 'city', label: 'City' },
  { key: 'company', label: 'Company' },
  { key: 'jobTitle', label: 'Job Title' },
  { key: 'industry', label: 'Industry' },
  { key: 'socials', label: 'Socials' }
];

function displayVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (Array.isArray(val)) return val.length ? val.join(', ') : '—';
  return String(val);
}

function isEmailBlocked(left: Person, right: Person): boolean {
  return left.verified && right.verified && left.email !== right.email;
}

export default function Merge({
  left,
  right,
  onClose,
  onSaved
}: {
  left: Person;
  right: Person;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  // Each field starts on the surviving record, unless only the other one has a value.
  const [choices, setChoices] = useState<Record<string, 'left' | 'right'>>(() => {
    const blank = (value: unknown) => !value || (Array.isArray(value) && !value.length);
    return Object.fromEntries(
      FIELDS.map(({ key }) => {
        const takeRight =
          key === 'email'
            ? right.verified && !left.verified
            : (blank(left[key]) && !blank(right[key])) ||
              // The same name, with only the other record linked to the company.
              (key === 'company' &&
                left.company === right.company &&
                !left.companyId &&
                !!right.companyId);
        return [key, takeRight ? 'right' : 'left'];
      })
    );
  });

  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const blocked = isEmailBlocked(left, right);

  const fromRight = FIELDS.flatMap(({ key }) => (choices[key] === 'right' ? [key] : []));

  async function doMerge() {
    setSaving(true);
    setError(null);
    try {
      const res = await request<{ id: string }>('merge', {
        keepId: left.id,
        dropId: right.id,
        keepRevision: left.revision,
        dropRevision: right.revision,
        fromRight
      });
      onSaved(res.id);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Merge failed');
      setSaving(false);
      setConfirm(false);
    }
  }

  function toggleChoice(key: string, side: 'left' | 'right') {
    if (key === 'email' && side === 'right' && left.verified) return;
    if (key === 'email' && side === 'left' && right.verified && !left.verified) return;
    setChoices((c) => ({ ...c, [key]: side }));
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side='right'
        className='data-[side=right]:w-full data-[side=right]:sm:max-w-2xl w-full sm:max-w-2xl overflow-y-auto p-0'
      >
        <SheetHeader className='px-4 pt-5 pb-3 border-b sticky top-0 bg-card z-10'>
          <SheetTitle className='text-base font-semibold'>Merge Attendees</SheetTitle>
          <p className='text-xs text-muted-foreground'>
            Left record survives. Choose which value to keep for each field.
          </p>
        </SheetHeader>

        {blocked && (
          <div
            role='alert'
            className='mx-4 mt-4 rounded-xl bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive'
          >
            Cannot merge: both records have different verified email addresses.
          </div>
        )}

        <div className='px-2 pb-4 mt-2'>
          <div className='grid grid-cols-[1fr_auto_1fr] gap-0 text-xs font-medium text-muted-foreground px-2 py-1'>
            <span>
              {left.firstName} {left.lastName}
            </span>
            <span className='w-16 text-center'>Field</span>
            <span className='text-right'>
              {right.firstName} {right.lastName}
            </span>
          </div>

          {FIELDS.map(({ key, label }) => {
            const lv = left[key];
            const rv = right[key];
            // A typed company name and the same company linked from the directory differ.
            const linkDiffers = key === 'company' && left.companyId !== right.companyId;
            const same = JSON.stringify(lv) === JSON.stringify(rv) && !linkDiffers;
            const chosen = choices[key] ?? 'left';
            const linked = (p: Person) => (linkDiffers && p.companyId ? ' (linked)' : '');
            const lStr = displayVal(lv) + linked(left);
            const rStr = displayVal(rv) + linked(right);
            const emailLocked = key === 'email' && (left.verified || right.verified);

            return (
              <div
                key={key}
                className={`grid grid-cols-[1fr_auto_1fr] gap-0 items-start border rounded-xl my-1 px-2 py-2 ${
                  !same ? 'border-primary/30 bg-primary/5' : 'border-transparent'
                }`}
              >
                <button
                  type='button'
                  disabled={same || (emailLocked && left.verified && !right.verified)}
                  onClick={() => toggleChoice(key as string, 'left')}
                  className={`text-left text-xs min-h-11 flex flex-col justify-center pr-1 rounded focus-visible:outline-2 focus-visible:outline-primary ${
                    chosen === 'left' && !same
                      ? 'font-semibold text-primary'
                      : 'text-muted-foreground'
                  } disabled:cursor-default`}
                  aria-label={`Keep left ${label}`}
                  aria-pressed={chosen === 'left'}
                >
                  {key === 'photo' && typeof lv === 'string' && lv ? (
                    <Image
                      unoptimized
                      width={80}
                      height={80}
                      src={lv}
                      alt=''
                      className='w-10 h-10 rounded-full object-cover'
                    />
                  ) : (
                    <span>{lStr}</span>
                  )}
                  {key === 'email' && left.verified && (
                    <span className='text-[10px] text-primary mt-0.5'>✓ verified</span>
                  )}
                </button>

                <div className='w-16 text-center text-[10px] text-muted-foreground font-medium pt-3 shrink-0'>
                  {label}
                  {!same && (
                    <div className='mt-1 flex justify-center'>
                      <span className='text-primary text-xs'>≠</span>
                    </div>
                  )}
                </div>

                <button
                  type='button'
                  disabled={
                    same ||
                    (emailLocked && right.verified && !left.verified) ||
                    (key === 'email' && left.verified && right.verified)
                  }
                  onClick={() => toggleChoice(key as string, 'right')}
                  className={`text-right text-xs min-h-11 flex flex-col justify-center items-end pl-1 rounded focus-visible:outline-2 focus-visible:outline-primary ${
                    chosen === 'right' && !same
                      ? 'font-semibold text-primary'
                      : 'text-muted-foreground'
                  } disabled:cursor-default`}
                  aria-label={`Keep right ${label}`}
                  aria-pressed={chosen === 'right'}
                >
                  {key === 'photo' && typeof rv === 'string' && rv ? (
                    <Image
                      unoptimized
                      width={80}
                      height={80}
                      src={rv}
                      alt=''
                      className='w-10 h-10 rounded-full object-cover'
                    />
                  ) : (
                    <span>{rStr}</span>
                  )}
                  {key === 'email' && right.verified && (
                    <span className='text-[10px] text-primary mt-0.5'>✓ verified</span>
                  )}
                </button>
              </div>
            );
          })}

          <div className='mt-3 mx-2 rounded-xl bg-muted border px-3 py-2 text-xs text-muted-foreground space-y-0.5'>
            <div>Tags: union of both records</div>
            <div>Notes & event history: all preserved</div>
            <div>Acquisition source: left record retained</div>
            <div>Marketing consent: cleared, so ask again</div>
          </div>

          {error && (
            <div
              role='alert'
              className='mt-3 mx-2 rounded-xl bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive'
            >
              {error}
            </div>
          )}

          <div className='flex gap-2 mt-4 px-2'>
            <Button
              variant='outline'
              className='flex-1 min-h-11'
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              className='flex-1 min-h-11'
              disabled={blocked || saving}
              onClick={() => setConfirm(true)}
            >
              Merge Records
            </Button>
          </div>
        </div>

        {confirm && (
          <ConfirmDialog
            title='Merge attendees?'
            description={`"${right.firstName} ${right.lastName}" will merge into "${left.firstName} ${left.lastName}". This cannot be undone. Both profiles cannot have an active registration for the same event.`}
            confirmLabel={saving ? 'Merging…' : 'Confirm Merge'}
            onCancel={() => setConfirm(false)}
            confirmDisabled={saving}
            onConfirm={doMerge}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
