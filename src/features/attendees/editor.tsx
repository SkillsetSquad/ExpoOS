'use client';
import Image from 'next/image';
import React, { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchSelect } from '@/components/ui/search-select';
import { SuggestInput } from '@/components/ui/suggest-input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/features/workspace/components/forms';
import { request, personPath, type Person, type Option, type SaveResult } from './api';
import { SOURCE_OPTIONS, sourceLabel } from './labels';

import {
  phoneCountryOptions,
  splitPhoneNumber,
  internationalPhoneNumber
} from '@/lib/phone-number';
const countries = phoneCountryOptions.map((o) => o.label.slice(o.label.indexOf(' ') + 1));
const INDUSTRIES = [
  'Technology',
  'Finance',
  'Healthcare',
  'Education',
  'Retail',
  'Manufacturing',
  'Media',
  'Consulting',
  'Nonprofit',
  'Other'
];

type DuplicateState =
  | { type: 'exact'; duplicates: Person[] }
  | { type: 'similar'; duplicates: Person[] }
  | null;

export default function Editor({
  person,
  events,
  onClose,
  onSaved
}: {
  person?: Person;
  events: Option[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const isEdit = !!person;
  const router = useRouter();
  const { country: initDial, nationalNumber: initLocal } = splitPhoneNumber(person?.phone);
  const [source, setSource] = useState(person?.source ?? 'Manual');

  const [firstName, setFirstName] = useState(person?.firstName ?? '');
  const [lastName, setLastName] = useState(person?.lastName ?? '');
  const [email, setEmail] = useState(person?.email ?? '');
  const [dial, setDial] = useState<string>(initDial);
  const [localPhone, setLocalPhone] = useState<string>(initLocal);
  const [country, setCountry] = useState(person?.country ?? '');
  const [state, setState] = useState(person?.state ?? '');
  const [city, setCity] = useState(person?.city ?? '');
  const [company, setCompany] = useState(person?.company ?? '');
  const [companyId, setCompanyId] = useState<string | null>(person?.companyId ?? null);
  const [companyLabel, setCompanyLabel] = useState(person?.company ?? '');
  const [jobTitle, setJobTitle] = useState(person?.jobTitle ?? '');
  const [industry, setIndustry] = useState(person?.industry ?? '');
  const [socialsRaw, setSocialsRaw] = useState((person?.socials ?? []).join('\n'));
  const [tagsRaw, setTagsRaw] = useState((person?.tags ?? []).join('\n'));
  const [consent, setConsent] = useState(person?.consent ?? false);
  const [eventId, setEventId] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(person?.photo ?? null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [companyOptions, setCompanyOptions] = useState<Option[]>([]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateState>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const companySearchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A new address has not consented, whatever the old one had agreed to.
  const emailChanged = !!person && person.email.toLowerCase() !== email.trim().toLowerCase();

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!firstName.trim()) e.firstName = 'First name is required';
    if (!email.trim()) e.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'Enter a valid email';
    if (localPhone.trim() && !internationalPhoneNumber(localPhone, dial))
      e.phone = 'Include the country code.';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleCompanySearch(q: string) {
    if (companySearchRef.current) clearTimeout(companySearchRef.current);
    if (!q.trim()) {
      setCompanyOptions([]);
      return;
    }
    companySearchRef.current = setTimeout(async () => {
      try {
        const opts = await request<Option[]>('companies?q=' + encodeURIComponent(q));
        setCompanyOptions(opts);
      } catch {
        setCompanyOptions([]);
      }
    }, 300);
  }

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, photo: 'Photo must be under 5MB' }));
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrors((prev) => ({ ...prev, photo: 'JPEG, PNG or WebP only' }));
      return;
    }
    setErrors((prev) => {
      const n = { ...prev };
      delete n.photo;
      return n;
    });
    setPhotoFile(file);
    setRemovePhoto(false);
    const reader = new FileReader();
    reader.addEventListener('load', () => setPhotoPreview(String(reader.result)));
    reader.readAsDataURL(file);
  }

  async function doSave(allowSimilar = false) {
    if (!validate()) return;
    if (saving) return;
    setSaving(true);
    setGlobalError('');
    try {
      const details: Record<string, unknown> = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: localPhone.trim() ? (internationalPhoneNumber(localPhone, dial) ?? localPhone) : '',
        country,
        state: state.trim(),
        city: city.trim(),
        company: companyId ? companyLabel : company.trim(),
        companyId,
        jobTitle: jobTitle.trim(),
        industry,
        socials: socialsRaw
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        tags: tagsRaw
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        consent: consent && !emailChanged,
        source
      };
      if (isEdit) {
        details.id = person!.id;
        details.revision = person!.revision;
      }
      if (!isEdit && eventId) details.eventId = eventId;
      if (removePhoto) details.removePhoto = true;
      if (allowSimilar) details.allowSimilar = true;

      const fd = new FormData();
      fd.append('details', JSON.stringify(details));
      if (photoFile) fd.append('photo', photoFile);

      const result = await request<SaveResult>('save', fd);

      if ('id' in result) {
        onSaved(result.id);
      } else if (result.exact) {
        setDuplicates({ type: 'exact', duplicates: result.duplicates });
      } else {
        setDuplicates({ type: 'similar', duplicates: result.duplicates });
      }
    } catch (err: unknown) {
      setGlobalError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const eventOptions = [
    { value: '', label: 'No event' },
    ...events.map((e) => ({ value: e.id, label: e.name }))
  ];

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side='right'
        className='data-[side=right]:w-full data-[side=right]:sm:max-w-2xl w-full sm:max-w-2xl overflow-y-auto p-5'
      >
        <SheetHeader className='mb-4'>
          <SheetTitle>{isEdit ? 'Edit Attendee' : 'Add Attendee'}</SheetTitle>
        </SheetHeader>

        <div className='grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1'>
          <Field label='First Name *' error={errors.firstName}>
            <Input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder='Jane'
              className='min-h-11'
              aria-invalid={!!errors.firstName}
            />
          </Field>

          <Field label='Last Name'>
            <Input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder='Smith'
              className='min-h-11'
            />
          </Field>

          <Field label='Email *' error={errors.email}>
            <Input
              type='email'
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder='jane@example.com'
              className='min-h-11'
              aria-invalid={!!errors.email}
            />
          </Field>

          <Field label='Phone' error={errors.phone}>
            <div className='flex gap-2'>
              <div className='w-28 shrink-0'>
                <Select
                  aria-label='Country code'
                  options={[{ value: '', label: 'Code' }, ...phoneCountryOptions]}
                  value={dial}
                  onValueChange={setDial}
                />
              </div>
              <Input
                value={localPhone}
                onChange={(e) => setLocalPhone(e.target.value)}
                placeholder='555 000 0000'
                className='min-h-11 min-w-0 flex-1'
              />
            </div>
          </Field>

          <Field label='Country'>
            <SuggestInput suggestions={countries} value={country} onValueChange={setCountry} />
          </Field>

          <Field label='State / Province'>
            <Input
              value={state}
              onChange={(e) => setState(e.target.value)}
              placeholder='California'
              className='min-h-11'
            />
          </Field>

          <Field label='City'>
            <Input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder='San Francisco'
              className='min-h-11'
            />
          </Field>

          <Field label='Job Title'>
            <Input
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder='Head of Marketing'
              className='min-h-11'
            />
          </Field>

          <Field label='Company'>
            <SearchSelect
              searchLabel='Search companies'
              options={companyOptions.map((o) => ({ value: o.id, label: o.name }))}
              value={companyId ?? ''}
              onValueChange={(v) => {
                const opt = companyOptions.find((o) => o.id === v);
                setCompanyId(v || null);
                setCompanyLabel(opt?.name ?? company);
                if (opt) setCompany(opt.name);
              }}
              onSearchChange={handleCompanySearch}
              selectedLabel={companyId ? companyLabel : undefined}
              placeholder='Search companies'
            />
          </Field>

          {companyId ? (
            <Button variant='outline' onClick={() => setCompanyId(null)}>
              Unlink company
            </Button>
          ) : (
            <Field label='Company name'>
              <Input value={company} onChange={(e) => setCompany(e.target.value)} />
            </Field>
          )}
          <Field label='Industry'>
            <SuggestInput suggestions={INDUSTRIES} value={industry} onValueChange={setIndustry} />
          </Field>

          <Field label='Source'>
            {isEdit ? (
              <div className='min-h-11 flex items-center px-3 rounded-xl bg-muted text-sm text-muted-foreground border'>
                {sourceLabel(source)}
              </div>
            ) : (
              <Select options={SOURCE_OPTIONS} value={source} onValueChange={setSource} />
            )}
          </Field>

          {!isEdit && (
            <Field label='Register for Event'>
              <Select options={eventOptions} value={eventId} onValueChange={setEventId} />
            </Field>
          )}

          <div className='sm:col-span-2'>
            <Field label='Social Profiles (one URL per line)'>
              <textarea
                value={socialsRaw}
                onChange={(e) => setSocialsRaw(e.target.value)}
                placeholder='https://linkedin.com/in/janesmith'
                rows={3}
                className='w-full rounded-xl border bg-card px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/30'
              />
            </Field>
          </div>

          <div className='sm:col-span-2'>
            <Field label='Tags (one per line)'>
              <textarea
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder='vip'
                rows={3}
                className='w-full rounded-xl border bg-card px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/30'
              />
            </Field>
          </div>

          <div className='sm:col-span-2 space-y-1'>
            <p className='text-sm font-medium'>Photo</p>
            <div className='flex items-start gap-4'>
              {photoPreview && !removePhoto && (
                <Image
                  unoptimized
                  width={80}
                  height={80}
                  src={photoPreview}
                  alt='Preview'
                  className='h-16 w-16 rounded-xl object-cover border'
                />
              )}
              <div className='flex flex-col gap-2'>
                <Button
                  type='button'
                  variant='outline'

                  className='min-h-11'
                  onClick={() => fileRef.current?.click()}
                >
                  {photoPreview && !removePhoto ? 'Change Photo' : 'Upload Photo'}
                </Button>
                <input
                  ref={fileRef}
                  type='file'
                  accept='image/jpeg,image/png,image/webp'
                  className='hidden'
                  onChange={handlePhotoChange}
                />
                {(photoPreview || person?.photo) && (
                  <label className='flex items-center gap-2 text-sm text-muted-foreground cursor-pointer'>
                    <input
                      type='checkbox'
                      checked={removePhoto}
                      onChange={(e) => {
                        setRemovePhoto(e.target.checked);
                        if (e.target.checked) {
                          setPhotoFile(null);
                          setPhotoPreview(null);
                        }
                      }}
                      className='rounded'
                    />
                    Remove photo
                  </label>
                )}
                {errors.photo && (
                  <p role='alert' className='text-xs text-destructive'>
                    {errors.photo}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className='sm:col-span-2'>
            <label className='flex items-center gap-3 min-h-11 cursor-pointer select-none'>
              <input
                type='checkbox'
                checked={consent && !emailChanged}
                disabled={emailChanged}
                onChange={(e) => setConsent(e.target.checked)}
                className='rounded'
              />
              <span className='text-sm'>Explicit marketing consent given</span>
            </label>
          </div>
        </div>

        {globalError && (
          <p role='alert' className='mt-4 text-sm text-destructive'>
            {globalError}
          </p>
        )}
        <div className='mt-6 flex justify-end gap-3'>
          <Button variant='outline' onClick={onClose} className='min-h-11'>
            Cancel
          </Button>
          <Button onClick={() => doSave(false)} disabled={saving} className='min-h-11'>
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Attendee'}
          </Button>
        </div>

        {duplicates?.type === 'exact' && (
          <ConfirmDialog
            title='Duplicate Found'
            description={`An attendee with this email already exists.`}
            confirmLabel='View Existing'
            onCancel={() => setDuplicates(null)}
            onConfirm={() => {
              const p = duplicates.duplicates[0];
              if (p) router.push(personPath(p.id));
              setDuplicates(null);
            }}
          />
        )}

        {duplicates?.type === 'similar' && (
          <ConfirmDialog
            title='Similar Attendees Found'
            description={`${duplicates.duplicates.length} possible matches found: ${duplicates.duplicates.map((a) => a.email).join(', ')}. Save anyway or review existing records.`}
            confirmLabel='Save Anyway'
            onCancel={() => setDuplicates(null)}
            onConfirm={() => {
              setDuplicates(null);
              doSave(true);
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
