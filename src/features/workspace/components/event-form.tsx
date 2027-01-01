'use client';

import { PackageCatalogue } from '@/features/sponsorship/components';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchSelect } from '@/components/ui/search-select';
import { Select } from '@/components/ui/select';
import { SuggestInput } from '@/components/ui/suggest-input';
import { useHydrated } from '@/hooks/use-hydrated';
import { apiRequest } from '@/lib/api-client';
import {
  eventStatuses,
  isPublishing,
  slugify,
  statusLabels,
  type EventDetails,
  type EventStatus,
  type ImageKind
} from '../event-types';
import { eventEditPath } from '../model';
import {
  tidyValues,
  toPayload,
  toValues,
  validateValues,
  type EventErrors,
  type EventValues
} from './event-form-values';
import { EventImages, type EventImageUrls } from './event-images';
import { EventPreview } from './event-preview';
import { panelClass } from './form-styles';
import { Field, FormSection } from './forms';
import { useSwitchGuard } from './navigation';

type Props = {
  event?: EventDetails;
  defaults: { currency: string; timezone: string };
  currencies: string[];
  timezones: string[];
  countries: string[];
  managers: { id: string; name: string }[];
  canAssign: boolean;
};

/** Amount inputs refuse keystrokes that could not become a valid amount. */
const partialAmount = /^\d{0,15}(\.\d{0,3})?$/;

export function EventForm({
  event,
  defaults,
  currencies,
  timezones,
  countries,
  managers,
  canAssign
}: Props) {
  const router = useRouter();
  const hydrated = useHydrated();
  const top = useRef<HTMLDivElement>(null);
  // A ref, so a save started from an older render still sees one that is already running.
  const running = useRef(false);
  const stagedImages = useRef(new Map<ImageKind, { file: File; url: string }>());

  const [values, setValues] = useState(() => toValues(event, defaults));
  const [savedValues, setSavedValues] = useState(values);
  const [record, setRecord] = useState({
    id: event?.id,
    revision: event?.revision ?? 0,
    everPublished: event?.everPublished ?? false
  });
  const [images, setImages] = useState<EventImageUrls>({
    logo: event?.logoUrl ?? null,
    banner: event?.bannerUrl ?? null
  });
  // A new event's slug follows its name until someone types one.
  const [slugEdited, setSlugEdited] = useState(!!event);
  const [errors, setErrors] = useState<EventErrors>({});
  const [formError, setFormError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<EventStatus | null>(null);
  const [packageEditing, setPackageEditing] = useState(false);

  const dirty =
    JSON.stringify(values) !== JSON.stringify(savedValues) ||
    (!record.id && !!(images.logo || images.banner));
  const canPublish =
    !!values.startDate && values.endDate >= values.startDate && timezones.includes(values.timezone);

  async function run(task: string, work: () => Promise<boolean>) {
    if (running.current) return false;
    running.current = true;
    setBusy(task);
    try {
      return await work();
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  function save(openSaved: boolean) {
    return run('save', async () => {
      const next = tidyValues(values);
      const problems = validateValues(next, timezones);
      setErrors(problems);
      setFormError('');
      setSaved(false);
      if (Object.keys(problems).length) return false;
      const queued = stagedImages.current;
      const details = JSON.stringify({
        ...toPayload(next, { sendSlug: slugEdited, canAssign }),
        id: record.id,
        revision: record.revision
      });
      let endpoint = '/workspace/' + (record.id ? 'edit-event' : 'create-event');
      let body: FormData | string = details;
      if (!record.id && queued.size) {
        endpoint = '/events/create';
        const form = new FormData();
        form.set('details', details);
        for (const [kind, { file }] of queued) form.set(kind, file);
        body = form;
      }
      try {
        const response = await apiRequest(endpoint, { method: 'POST', body });
        const result = await response.json();
        if (!response.ok) {
          setFormError(result.error ?? 'Could not save this event.');
          return false;
        }
        const stored: EventValues = {
          ...next,
          slug: result.slug,
          revenueTarget: result.revenueTarget ?? '',
          expenseBudget: result.expenseBudget ?? ''
        };
        setValues(stored);
        setSavedValues(stored);
        setSlugEdited(true);
        setRecord({
          id: result.id,
          revision: result.revision,
          everPublished: record.everPublished || isPublishing(stored.status)
        });
        if (queued.size) {
          const savedImages: EventImageUrls = { logo: null, banner: null };
          for (const [kind, { url }] of queued) {
            savedImages[kind] = '/api/events/' + result.id + '/' + kind + '?v=' + result.revision;
            URL.revokeObjectURL(url);
          }
          queued.clear();
          setImages(savedImages);
        }
        setSaved(true);
        if (openSaved) router.push(eventEditPath(result.id));
        router.refresh();
        return true;
      } catch {
        setFormError('Could not save this event. Please try again.');
        return false;
      }
    });
  }

  function stageImage(kind: ImageKind, file?: File) {
    if (running.current) return;
    const queued = stagedImages.current;
    const previous = queued.get(kind);
    if (previous) URL.revokeObjectURL(previous.url);
    const next = file ? { file, url: URL.createObjectURL(file) } : null;
    if (next) queued.set(kind, next);
    else queued.delete(kind);
    setImages((current) => ({ ...current, [kind]: next?.url ?? null }));
  }

  useEffect(() => {
    const queued = stagedImages.current;
    return () => {
      for (const { url } of queued.values()) URL.revokeObjectURL(url);
      queued.clear();
    };
  }, []);

  const guarded = dirty || packageEditing;
  useSwitchGuard(
    guarded
      ? {
          name: values.name || 'New event',
          save: () => {
            if (packageEditing) {
              setFormError('Save or cancel the package draft before leaving.');
              return Promise.resolve(false);
            }
            return save(false);
          }
        }
      : null
  );

  useEffect(() => {
    if (!guarded) return;
    const warn = (unload: BeforeUnloadEvent) => unload.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [guarded]);

  useEffect(() => {
    if (Object.keys(errors).length)
      document.querySelector('[data-field-error]')?.scrollIntoView({ block: 'center' });
  }, [errors]);
  useEffect(() => {
    if (formError || saved || pendingStatus) top.current?.scrollIntoView({ block: 'start' });
  }, [formError, saved, pendingStatus]);

  function set<Key extends keyof EventValues>(key: Key, value: EventValues[Key]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  /** Props that connect a picker to one field. */
  function pick(key: Exclude<keyof EventValues, 'status'>) {
    return { value: values[key], onValueChange: (value: string) => set(key, value) };
  }

  /** Props that connect a text input to one field. */
  function bind(key: Exclude<keyof EventValues, 'status'>) {
    return {
      value: values[key],
      onChange: (change: ChangeEvent<HTMLInputElement>) => set(key, change.target.value)
    };
  }

  function bindAmount(key: 'revenueTarget' | 'expenseBudget') {
    return {
      inputMode: 'decimal' as const,
      placeholder: '0.000',
      value: values[key],
      onChange: (change: ChangeEvent<HTMLInputElement>) => {
        if (partialAmount.test(change.target.value)) set(key, change.target.value);
      }
    };
  }

  function changeName(name: string) {
    setValues((current) => ({
      ...current,
      name,
      slug: slugEdited || record.everPublished ? current.slug : slugify(name)
    }));
  }

  function changeSlug(text: string) {
    setSlugEdited(true);
    set(
      'slug',
      text
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/--+/g, '-')
        .slice(0, 90)
    );
  }

  function changeStatus(status: EventStatus) {
    // The first publication cannot be undone, so it is confirmed.
    if (!record.everPublished && isPublishing(status)) setPendingStatus(status);
    else set('status', status);
  }

  function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (!pendingStatus) void save(!record.id);
  }

  return (
    <PageShell title={event ? 'Edit event' : 'New event'} className='mx-auto w-full max-w-6xl'>
      <div ref={top} className='space-y-3 empty:hidden'>
        {pendingStatus && (
          <div className='bg-muted space-y-3 rounded-xl border p-4' role='alert'>
            <p className='text-sm'>
              Setting the status to {statusLabels[pendingStatus]} makes the event details and
              branding public through the API and permanently locks the slug. This cannot be undone.
              Continue?
            </p>
            <div className='flex gap-2'>
              <Button
                type='button'
                onClick={() => {
                  set('status', pendingStatus);
                  setPendingStatus(null);
                }}
              >
                Confirm
              </Button>
              <Button type='button' variant='outline' onClick={() => setPendingStatus(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {formError && (
          <p role='alert' className='text-destructive text-sm'>
            {formError}
          </p>
        )}
        {saved && !dirty && (
          <p
            role='status'
            className='border-success/30 bg-success/10 text-success rounded-lg border px-4 py-3 text-sm'
          >
            Event saved.
          </p>
        )}
      </div>

      <div className='grid items-start gap-5 lg:grid-cols-[1fr_300px]'>
        <form method='post' noValidate onSubmit={submit}>
          <fieldset disabled={!hydrated || busy === 'save'} className='min-w-0 space-y-5'>
            <EventImages
              eventId={record.id}
              revision={record.revision}
              images={images}
              busy={busy}
              run={run}
              onStage={stageImage}
              onChange={(kind, url, revision) => {
                setImages((current) => ({ ...current, [kind]: url }));
                setRecord((current) => ({ ...current, revision }));
              }}
            />

            <FormSection title='Identity'>
              <Field label='Event name' error={errors.name}>
                <Input
                  required
                  maxLength={100}
                  value={values.name}
                  onChange={(change) => changeName(change.target.value)}
                />
              </Field>
              <Field
                label={record.everPublished ? 'Slug (locked)' : 'Slug'}
                hint={
                  record.everPublished
                    ? 'The slug is permanently locked after the first publish.'
                    : undefined
                }
              >
                <Input
                  readOnly={record.everPublished}
                  value={values.slug}
                  onChange={(change) => changeSlug(change.target.value)}
                />
              </Field>
              <Field
                label='Status'
                hint={
                  !canPublish
                    ? 'Set both dates and a timezone to publish or go live.'
                    : record.everPublished
                      ? values.status === 'DRAFT' || values.status === 'PLANNING'
                        ? 'Hidden from the public API while in this status.'
                        : 'Publicly visible through the API.'
                      : undefined
                }
              >
                <Select
                  value={values.status}
                  onValueChange={(status) => changeStatus(status as EventStatus)}
                  options={eventStatuses.map((status) => ({
                    value: status,
                    label: statusLabels[status],
                    disabled: !canPublish && isPublishing(status)
                  }))}
                />
              </Field>
            </FormSection>

            <FormSection title='Schedule'>
              <div className='grid gap-4 sm:grid-cols-2'>
                <Field label='Start date' error={errors.startDate}>
                  <DatePicker
                    {...pick('startDate')}
                    rangeStart={values.startDate}
                    rangeEnd={values.endDate}
                  />
                </Field>
                <Field label='End date' error={errors.endDate}>
                  <DatePicker
                    {...pick('endDate')}
                    min={values.startDate || undefined}
                    rangeStart={values.startDate}
                    rangeEnd={values.endDate}
                  />
                </Field>
              </div>
              <Field label='Timezone' error={errors.timezone}>
                <SearchSelect
                  {...pick('timezone')}
                  searchLabel='Search timezones'
                  options={timezones.map((zone) => ({
                    value: zone,
                    label: zone.replaceAll('_', ' ')
                  }))}
                />
              </Field>
            </FormSection>

            <FormSection title='Location'>
              <Field label='Country'>
                <SuggestInput {...pick('country')} suggestions={countries} maxLength={100} />
              </Field>
              <div className='grid gap-4 sm:grid-cols-2'>
                <Field label='City'>
                  <Input maxLength={120} {...bind('city')} />
                </Field>
                <Field label='Venue'>
                  <Input maxLength={300} {...bind('venue')} />
                </Field>
              </div>
            </FormSection>

            <FormSection title='Finance and attendance'>
              <Field label='Currency'>
                <SearchSelect
                  {...pick('currency')}
                  searchLabel='Search currencies'
                  options={currencies.map((currency) => ({ value: currency, label: currency }))}
                />
              </Field>
              <Field label='Expected attendance' error={errors.expectedAttendance}>
                <Input inputMode='numeric' placeholder='0' {...bind('expectedAttendance')} />
              </Field>
              <Field label='Revenue target' error={errors.revenueTarget}>
                <Input {...bindAmount('revenueTarget')} />
              </Field>
              <Field label='Expense budget' error={errors.expenseBudget}>
                <Input {...bindAmount('expenseBudget')} />
              </Field>
            </FormSection>

            {canAssign && (
              <div className={panelClass}>
                <Field label='Event manager'>
                  <Select
                    {...pick('managerId')}
                    options={[
                      { value: '', label: 'Unassigned' },
                      ...managers.map((manager) => ({ value: manager.id, label: manager.name }))
                    ]}
                  />
                </Field>
              </div>
            )}

            <Button type='submit' size='lg' className='w-full' disabled={!!busy || !!pendingStatus}>
              {busy === 'save' ? 'Saving…' : record.id ? 'Save changes' : 'Create event'}
            </Button>
          </fieldset>
        </form>
        <EventPreview {...values} images={images} />
      </div>
      {record.id && canAssign && (
        <PackageCatalogue
          key={record.id}
          eventId={record.id}
          currency={savedValues.currency}
          onEditingChange={setPackageEditing}
        />
      )}
    </PageShell>
  );
}
