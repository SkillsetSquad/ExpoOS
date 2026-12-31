'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import { controlClass } from '@/components/ui/picker-styles';
import { SearchSelect } from '@/components/ui/search-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { SuggestInput } from '@/components/ui/suggest-input';
import { Field } from '@/features/workspace/components/forms';
import { cn } from '@/lib/utils';
import { countries } from '@/features/workspace/countries';
import { phoneCountryOptions } from '@/lib/phone-number';
import { listManagers, saveCompany } from './api';
import type { CompanyProfile, DuplicateCompany, Manager } from './types';
import { WhatsAppField } from './whatsapp-field';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called with the saved company id when create/update succeeds. */
  onSaved: (id: string) => void;
  /** When editing, pass the existing profile. */
  editing?: CompanyProfile;
}

export function CompanyFormSheet({ open, onClose, onSaved, editing }: Props) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className='w-full overflow-y-auto sm:max-w-lg'>
        {/* Mount FormBody fresh on each open so state resets automatically */}
        {open && <FormBody editing={editing} onClose={onClose} onSaved={onSaved} />}
      </SheetContent>
    </Sheet>
  );
}

// ── Contact draft ────────────────────────────────────────────────────────────

interface ContactDraft {
  key: number;
  name: string;
  title: string;
  email: string;
  whatsapp: string;
  whatsappCountry: string;
}

let contactKeySeq = 0;
function nextContactKey() {
  return ++contactKeySeq;
}

function emptyContact(): ContactDraft {
  return {
    key: nextContactKey(),
    name: '',
    title: '',
    email: '',
    whatsapp: '',
    whatsappCountry: ''
  };
}

// ── ContactRow ───────────────────────────────────────────────────────────────

function ContactRow({
  draft,
  index,
  onChange,
  onRemove,
  disabled
}: {
  draft: ContactDraft;
  index: number;
  onChange: (patch: Partial<ContactDraft>) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const uid = useId();
  const selectedLabel = phoneCountryOptions.find((o) => o.value === draft.whatsappCountry)?.label;

  return (
    <div className='rounded-lg border border-border p-3 space-y-3'>
      <div className='flex items-center justify-between'>
        <span className='text-sm font-semibold'>Contact {index + 1}</span>
        <button
          type='button'
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Remove contact ${index + 1}`}
          className='flex items-center justify-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 min-h-[44px] min-w-[44px]'
        >
          <Icons.close className='size-4' aria-hidden />
        </button>
      </div>

      <div className='grid grid-cols-2 gap-3'>
        <div className='space-y-1'>
          <label htmlFor={uid + '-cname'} className='block text-sm font-medium'>
            Name *
          </label>
          <Input
            id={uid + '-cname'}
            value={draft.name}
            onChange={(e) => onChange({ name: e.target.value })}
            disabled={disabled}
            maxLength={120}
            placeholder='Full name'
          />
        </div>
        <div className='space-y-1'>
          <label htmlFor={uid + '-ctitle'} className='block text-sm font-medium'>
            Title
          </label>
          <Input
            id={uid + '-ctitle'}
            value={draft.title}
            onChange={(e) => onChange({ title: e.target.value })}
            disabled={disabled}
            maxLength={120}
            placeholder='e.g. CEO'
          />
        </div>
      </div>

      <div className='space-y-1'>
        <label htmlFor={uid + '-cemail'} className='block text-sm font-medium'>
          Email
        </label>
        <Input
          id={uid + '-cemail'}
          type='email'
          value={draft.email}
          onChange={(e) => onChange({ email: e.target.value })}
          disabled={disabled}
          maxLength={254}
        />
      </div>

      {/* WhatsApp – same layout as WhatsAppField but controlled */}
      <div className='flex flex-col gap-2 sm:flex-row sm:items-end'>
        <div className='sm:w-48 shrink-0'>
          <Field label='WhatsApp country code'>
            <SearchSelect
              searchLabel='Search country code'
              options={phoneCountryOptions}
              value={draft.whatsappCountry}
              selectedLabel={selectedLabel}
              placeholder='Country code'
              onValueChange={(v) => onChange({ whatsappCountry: v })}
              disabled={disabled}
            />
          </Field>
        </div>
        <div className='flex-1 space-y-1'>
          <label htmlFor={uid + '-cwa'} className='block text-sm font-medium'>
            WhatsApp number
          </label>
          <Input
            id={uid + '-cwa'}
            type='tel'
            inputMode='tel'
            value={draft.whatsapp}
            onChange={(e) => onChange({ whatsapp: e.target.value })}
            disabled={disabled}
            placeholder='Local number'
            maxLength={32}
          />
        </div>
      </div>
    </div>
  );
}

// ── FormBody ─────────────────────────────────────────────────────────────────

function FormBody({
  editing,
  onClose,
  onSaved
}: {
  editing?: CompanyProfile;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateCompany[]>([]);
  const [pendingBody, setPendingBody] = useState<Record<string, unknown> | null>(null);
  const [pendingLogo, setPendingLogo] = useState<File | null>(null);

  // Controlled country values (SuggestInput does not take part in FormData).
  const [companyCountry, setCompanyCountry] = useState(editing?.country ?? '');
  const [billingCountry, setBillingCountry] = useState(editing?.billingCountry ?? '');

  // Async manager search state — written only inside .then/.catch, never synchronously.
  const [managerQuery, setManagerQuery] = useState('');
  const [managerRetry, setManagerRetry] = useState(0);
  const [managerResult, setManagerResult] = useState<{
    query: string;
    retry: number;
    items: Manager[];
    error: string;
  } | null>(null);

  // Controlled manager selection.
  const [selectedManager, setSelectedManager] = useState<Manager | null>(
    editing?.manager ? { id: editing.manager.id, name: editing.manager.user.name } : null
  );

  // ── Logo upload (creation only) ──────────────────────────────────────────
  const isCreating = !editing;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);

  // Revoke the previous object URL whenever it changes (cleanup only — no state writes here).
  useEffect(() => {
    const url = logoPreviewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [logoPreviewUrl]);

  // ── Contacts (creation only) ─────────────────────────────────────────────
  const [contacts, setContacts] = useState<ContactDraft[]>([]);

  const formRef = useRef<HTMLFormElement>(null);

  // Load managers asynchronously; re-runs whenever the search query or retry counter changes.
  // State is written only inside .then/.catch so there are no synchronous setState calls
  // at the top of the effect (strict-lint safe). The cancelled guard prevents stale updates.
  useEffect(() => {
    let cancelled = false;
    // Capture the values this particular run is working with so we can stamp the result.
    const q = managerQuery;
    const r = managerRetry;
    listManagers(q)
      .then((res) => {
        if (!cancelled) {
          setManagerResult({ query: q, retry: r, items: res.items, error: '' });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setManagerResult({
            query: q,
            retry: r,
            items: [],
            error: 'Could not load managers. Check your connection and try again.'
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [managerQuery, managerRetry]);

  // A result is considered current only when its stamped query+retry match what we just asked for.
  // While a fetch is in-flight (or on first mount) resultIsCurrent is false and we show no stale data.
  const resultIsCurrent =
    managerResult !== null &&
    managerResult.query === managerQuery &&
    managerResult.retry === managerRetry;
  const managerFetching = !resultIsCurrent;
  const usableManagerItems = resultIsCurrent && !managerResult.error ? managerResult.items : [];
  const managerFetchError = resultIsCurrent ? managerResult.error : '';

  const storedManager = editing?.manager
    ? { id: editing.manager.id, name: editing.manager.user.name }
    : null;
  // With nothing typed, the list also offers to unassign and keeps the stored and currently
  // selected managers, who may be inactive or beyond the first page of results.
  // While a fetch is in-flight the pinned entries remain available; fresh items are added only
  // once the settled result is stamped with the matching query+retry.
  const listed = new Map<string, string>();
  if (!managerQuery) {
    listed.set('', 'Unassigned');
    for (const m of [storedManager, selectedManager]) if (m) listed.set(m.id, m.name);
  }
  for (const m of usableManagerItems) listed.set(m.id, m.name);
  const managerOptions = Array.from(listed, ([value, label]) => ({ value, label }));

  /** Clears the stale duplicate warning whenever any field changes. */
  function invalidateDuplicates() {
    setDuplicates([]);
    setPendingBody(null);
    setPendingLogo(null);
  }

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setLogoFile(file);
    setLogoPreviewUrl(file ? URL.createObjectURL(file) : null);
    invalidateDuplicates();
  }

  function removeLogo() {
    setLogoFile(null);
    setLogoPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    invalidateDuplicates();
  }

  function updateContact(key: number, patch: Partial<ContactDraft>) {
    setContacts((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));
    invalidateDuplicates();
  }

  function removeContact(key: number) {
    setContacts((prev) => prev.filter((c) => c.key !== key));
    invalidateDuplicates();
  }

  function addContact() {
    setContacts((prev) => [...prev, emptyContact()]);
    invalidateDuplicates();
  }

  function buildBody(allowDuplicate: boolean): Record<string, unknown> | null {
    if (!formRef.current) return null;
    const data = new FormData(formRef.current);

    // Validate contacts before building
    for (const c of contacts) {
      const hasAny = c.name || c.title || c.email || c.whatsapp;
      if (hasAny && !c.name) {
        setError('Each contact with any details filled must have a name.');
        return null;
      }
    }

    const validContacts = contacts.filter((c) => c.name || c.title || c.email || c.whatsapp);

    const body: Record<string, unknown> = {
      name: (data.get('name') as string | null) ?? '',
      website: (data.get('website') as string | null) ?? '',
      industry: (data.get('industry') as string | null) ?? '',
      country: companyCountry,
      email: (data.get('email') as string | null) ?? '',
      whatsapp: (data.get('whatsapp') as string | null) ?? '',
      whatsappCountry: (data.get('whatsappCountry') as string | null) ?? '',
      billingName: (data.get('billingName') as string | null) ?? '',
      billingTaxId: (data.get('billingTaxId') as string | null) ?? '',
      billingEmail: (data.get('billingEmail') as string | null) ?? '',
      billingAddress: (data.get('billingAddress') as string | null) ?? '',
      billingCountry: billingCountry,
      billingCity: (data.get('billingCity') as string | null) ?? '',
      billingPostalCode: (data.get('billingPostalCode') as string | null) ?? '',
      managerId: selectedManager?.id ?? null
    };

    if (editing) {
      body.companyId = editing.id;
      body.revision = editing.revision;
    }

    if (validContacts.length > 0) {
      body.contacts = validContacts.map(({ name, title, email, whatsapp, whatsappCountry }) => ({
        name,
        title,
        email,
        whatsapp,
        whatsappCountry
      }));
    }

    if (allowDuplicate) body.allowDuplicate = true;

    return body;
  }

  async function submit(allowDuplicate = false) {
    setError('');
    const body = buildBody(allowDuplicate);
    if (!body) return; // validation error already set

    setBusy(true);
    setDuplicates([]);
    try {
      const result = await saveCompany(body, isCreating ? logoFile : undefined);
      if (result.saved) {
        onSaved(result.company.id);
      } else {
        setDuplicates(result.duplicates);
        setPendingBody(body);
        // Preserve logo for confirmDuplicate – contacts are already in body
        setPendingLogo(isCreating ? logoFile : null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDuplicate() {
    if (!pendingBody) return;
    setBusy(true);
    setError('');
    try {
      const result = await saveCompany({ ...pendingBody, allowDuplicate: true }, pendingLogo);
      if (result.saved) {
        setDuplicates([]);
        onSaved(result.company.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const title = editing ? 'Edit company' : 'Add company';

  return (
    <>
      <SheetHeader>
        <SheetTitle className='text-xl font-bold'>{title}</SheetTitle>
        <SheetDescription>
          {editing
            ? `Updating ${editing.name}.`
            : 'Fill in the details to create a new company record.'}
        </SheetDescription>
      </SheetHeader>

      {duplicates.length > 0 && (
        <div className='mx-4 rounded-lg border border-warning/60 bg-warning/10 p-3 space-y-2'>
          <p className='text-sm font-semibold flex items-center gap-1.5'>
            <Icons.warning aria-hidden className='size-4 shrink-0' />
            Possible duplicate{duplicates.length > 1 ? 's' : ''} found
          </p>
          <ul className='space-y-1'>
            {duplicates.map((d) => (
              <li key={d.id} className='text-sm'>
                <span className='font-medium'>{d.name}</span>
                {d.website && (
                  <span className='text-muted-foreground ml-1.5'>
                    — {d.website.replace(/^https?:\/\//, '')}
                  </span>
                )}
                {d.archivedAt && <span className='text-muted-foreground ml-1.5'>(archived)</span>}
              </li>
            ))}
          </ul>
          <div className='flex flex-wrap gap-2 pt-1'>
            <Button onClick={() => void confirmDuplicate()} disabled={busy}>
              Create separate record anyway
            </Button>
            <Button variant='outline' onClick={() => setDuplicates([])}>
              Go back and check
            </Button>
          </div>
        </div>
      )}

      <form
        ref={formRef}
        onChange={invalidateDuplicates}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submit(false);
        }}
        className='px-4 pb-4 space-y-4'
      >
        <fieldset disabled={busy} className='contents'>
          {/* ── Company identity ───────────────────────────────────────── */}
          <section className='space-y-3'>
            <h2 className='text-base font-semibold'>Company</h2>
            <div className='space-y-1'>
              <label htmlFor={uid + '-name'} className='block text-sm font-medium'>
                Name *
              </label>
              <Input
                id={uid + '-name'}
                name='name'
                defaultValue={editing?.name ?? ''}
                required
                maxLength={160}
                autoFocus
              />
            </div>
            <div className='space-y-1'>
              <label htmlFor={uid + '-web'} className='block text-sm font-medium'>
                Website
              </label>
              <Input
                id={uid + '-web'}
                name='website'
                defaultValue={editing?.website ?? ''}
                type='text'
                inputMode='url'
                placeholder='https://'
                maxLength={2048}
              />
            </div>
            <div className='grid grid-cols-2 gap-3'>
              <Field label='Industry'>
                <Input name='industry' defaultValue={editing?.industry ?? ''} maxLength={100} />
              </Field>
              <Field label='Country'>
                <SuggestInput
                  suggestions={countries}
                  value={companyCountry}
                  maxLength={100}
                  onValueChange={(v) => {
                    setCompanyCountry(v);
                    invalidateDuplicates();
                  }}
                />
              </Field>
            </div>
            <div className='space-y-1'>
              <label htmlFor={uid + '-em'} className='block text-sm font-medium'>
                Email
              </label>
              <Input
                id={uid + '-em'}
                name='email'
                type='email'
                defaultValue={editing?.email ?? ''}
              />
            </div>
            <WhatsAppField defaultValue={editing?.whatsapp} onChange={invalidateDuplicates} />

            {/* ── Logo upload (creation only) ──────────────────────── */}
            {isCreating && (
              <div className='space-y-1'>
                <span className='block text-sm font-medium' id={uid + '-logo-label'}>
                  Company logo
                </span>
                <p className='text-xs text-muted-foreground'>
                  JPEG, PNG or WebP · max 5 MB · optional
                </p>
                {logoPreviewUrl ? (
                  <div className='flex items-center gap-3'>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={logoPreviewUrl}
                      alt='Logo preview'
                      className='h-16 w-16 rounded-lg border border-border object-contain bg-muted'
                    />
                    <div className='flex flex-col gap-1 min-w-0'>
                      <span className='text-sm text-foreground truncate max-w-[180px]'>
                        {logoFile?.name}
                      </span>
                      <button
                        type='button'
                        onClick={removeLogo}
                        disabled={busy}
                        className='flex items-center gap-1 text-xs text-destructive hover:underline disabled:pointer-events-none disabled:opacity-50 self-start'
                        aria-label='Remove selected logo'
                      >
                        <Icons.close className='size-3' aria-hidden />
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Input comes first so peer-focus-visible on the label works via CSS adjacent-sibling */}
                    <input
                      ref={fileInputRef}
                      id={uid + '-logo'}
                      type='file'
                      accept='image/jpeg,image/png,image/webp'
                      aria-labelledby={uid + '-logo-label'}
                      className='sr-only peer'
                      onChange={handleLogoChange}
                      disabled={busy}
                    />
                    <label
                      htmlFor={uid + '-logo'}
                      className={cn(
                        'flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-input px-4 py-3',
                        'text-sm text-muted-foreground hover:border-teal hover:text-foreground',
                        'transition-colors min-h-[44px]',
                        'peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2',
                        busy && 'pointer-events-none opacity-50'
                      )}
                    >
                      <Icons.upload className='size-4 shrink-0' aria-hidden />
                      Choose logo file
                    </label>
                  </>
                )}
              </div>
            )}
          </section>

          {/* ── Contacts (creation only) ───────────────────────────────── */}
          {isCreating && (
            <section className='space-y-3'>
              <div className='flex items-center justify-between pt-3'>
                <h2 className='text-base font-semibold'>Contacts</h2>
                <Button
                  type='button'
                  variant='outline'
                  onClick={addContact}
                  disabled={busy}
                  className='flex items-center gap-1'
                >
                  <Icons.add className='size-4' aria-hidden />
                  Add contact
                </Button>
              </div>
              {contacts.length === 0 && (
                <p className='text-sm text-muted-foreground'>
                  No contacts yet. Use the button above to add one.
                </p>
              )}
              {contacts.map((draft, i) => (
                <ContactRow
                  key={draft.key}
                  draft={draft}
                  index={i}
                  onChange={(patch) => updateContact(draft.key, patch)}
                  onRemove={() => removeContact(draft.key)}
                  disabled={busy}
                />
              ))}
            </section>
          )}

          {/* ── Relationship manager ────────────────────────────────────── */}
          <section className='space-y-3'>
            <h2 className='pt-3 text-base font-semibold'>Relationship manager</h2>
            {editing?.manager && (editing.manager.removedAt || editing.manager.user.disabled) && (
              <p className='text-xs text-warning font-medium'>
                Current manager ({editing.manager.user.name}) is inactive — reassignment
                recommended.
              </p>
            )}
            <Field label='Manager'>
              <SearchSelect
                searchLabel='Search members'
                options={managerOptions}
                value={selectedManager?.id ?? ''}
                selectedLabel={selectedManager?.name ?? 'Unassigned'}
                onSearchChange={setManagerQuery}
                onValueChange={(id) => {
                  setSelectedManager(id ? { id, name: listed.get(id) ?? '' } : null);
                  invalidateDuplicates();
                }}
              />
            </Field>
            {/* Passive in-flight indicator — rendered below the picker, never steals focus */}
            {managerFetching && !managerFetchError && (
              <p aria-live='polite' className='text-xs text-muted-foreground'>
                Searching…
              </p>
            )}
            {managerFetchError && (
              <div
                role='alert'
                className='flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive'
              >
                <span>{managerFetchError}</span>
                <button
                  type='button'
                  onClick={() => setManagerRetry((n) => n + 1)}
                  className='shrink-0 underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                >
                  Retry
                </button>
              </div>
            )}
          </section>

          {/* ── Billing details ─────────────────────────────────────────── */}
          <section className='space-y-3'>
            <h2 className='pt-3 text-base font-semibold'>Billing details</h2>
            <div className='space-y-1'>
              <label htmlFor={uid + '-bn'} className='block text-sm font-medium'>
                Billing name
              </label>
              <Input
                id={uid + '-bn'}
                name='billingName'
                defaultValue={editing?.billingName ?? ''}
                maxLength={160}
              />
            </div>
            <div className='grid grid-cols-2 gap-3'>
              <div className='space-y-1'>
                <label htmlFor={uid + '-btax'} className='block text-sm font-medium'>
                  Tax / GST ID
                </label>
                <Input
                  id={uid + '-btax'}
                  name='billingTaxId'
                  defaultValue={editing?.billingTaxId ?? ''}
                  maxLength={100}
                />
              </div>
              <div className='space-y-1'>
                <label htmlFor={uid + '-bem'} className='block text-sm font-medium'>
                  Billing email
                </label>
                <Input
                  id={uid + '-bem'}
                  name='billingEmail'
                  type='email'
                  defaultValue={editing?.billingEmail ?? ''}
                />
              </div>
            </div>
            <div className='space-y-1'>
              <label htmlFor={uid + '-badr'} className='block text-sm font-medium'>
                Address 1
              </label>
              <textarea
                id={uid + '-badr'}
                name='billingAddress'
                defaultValue={editing?.billingAddress ?? ''}
                maxLength={1000}
                placeholder='Street / building'
                rows={3}
                className={cn(controlClass, 'h-auto resize-none py-1.5 pointer-coarse:h-auto')}
              />
            </div>
            <div className='grid grid-cols-2 gap-3'>
              <div className='space-y-1'>
                <label htmlFor={uid + '-bcity'} className='block text-sm font-medium'>
                  City
                </label>
                <Input
                  id={uid + '-bcity'}
                  name='billingCity'
                  defaultValue={editing?.billingCity ?? ''}
                  maxLength={120}
                />
              </div>
              <div className='space-y-1'>
                <label htmlFor={uid + '-bpin'} className='block text-sm font-medium'>
                  Pin / Postal code
                </label>
                <Input
                  id={uid + '-bpin'}
                  name='billingPostalCode'
                  defaultValue={editing?.billingPostalCode ?? ''}
                  maxLength={32}
                  autoComplete='postal-code'
                  inputMode='text'
                />
              </div>
            </div>
            <Field label='Billing country'>
              <SuggestInput
                suggestions={countries}
                value={billingCountry}
                maxLength={100}
                onValueChange={(v) => {
                  setBillingCountry(v);
                  invalidateDuplicates();
                }}
              />
            </Field>
          </section>

          {error && (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          )}

          <div className='flex justify-end gap-2 pt-2'>
            <Button type='button' variant='outline' onClick={onClose}>
              Cancel
            </Button>
            <LoadingButton type='submit' loading={busy}>
              {editing ? 'Save changes' : 'Create company'}
            </LoadingButton>
          </div>
        </fieldset>
      </form>
    </>
  );
}
