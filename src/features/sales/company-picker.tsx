'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { IconBuilding, IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { LoadingButton } from '@/components/ui/loading-button';
import { Spinner } from '@/components/ui/spinner';
import { sales, type Company } from './api';

type Role = 'SPONSOR' | 'EXHIBITOR' | 'BOTH';

const roleOptions = [
  { value: 'SPONSOR', label: 'Sponsor' },
  { value: 'EXHIBITOR', label: 'Exhibitor' },
  { value: 'BOTH', label: 'Sponsor & Exhibitor' }
];

function DuplicatesDialog({
  duplicates,
  manager,
  onUseExisting,
  onOverride,
  onCancel
}: {
  duplicates: Company[];
  manager: boolean;
  onUseExisting: (c: Company) => void;
  onOverride: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const el = ref.current!;
    const stopEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.stopPropagation();
    };
    el.addEventListener('keydown', stopEsc);
    el.showModal();
    return () => {
      el.removeEventListener('keydown', stopEsc);
      el.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby={titleId}
      className='bg-card text-foreground m-auto w-96 max-w-[calc(100vw-2rem)] rounded-xl border p-6 backdrop:bg-black/50'
    >
      <p id={titleId} className='font-semibold'>
        Similar companies found
      </p>
      <p className='text-muted-foreground mt-1 text-sm'>
        One of these may already be the company you want to add.
      </p>
      <ul className='mt-3 space-y-2'>
        {duplicates.map((d) => (
          <li
            key={d.id}
            className='bg-muted flex items-center justify-between gap-3 rounded-lg p-3'
          >
            <div className='min-w-0'>
              <p className='truncate text-sm font-medium'>{d.name}</p>
              {d.websiteDomain && (
                <p className='text-muted-foreground truncate text-xs'>{d.websiteDomain}</p>
              )}
              {d.archived && (
                <p className='text-muted-foreground text-xs'>
                  Archived. An owner or admin must restore it first.
                </p>
              )}
            </div>
            <Button type='button' disabled={d.archived} onClick={() => onUseExisting(d)}>
              Use this
            </Button>
          </li>
        ))}
      </ul>
      <div className='mt-4 flex flex-col gap-2'>
        {manager && (
          <Button type='button' variant='outline' onClick={onOverride}>
            Create separate record
          </Button>
        )}
        <Button type='button' variant='ghost' onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </dialog>
  );
}

export function CompanyPicker({
  eventId,
  manager,
  company,
  onChange
}: {
  eventId: string;
  manager: boolean;
  company: Company | null;
  onChange: (company: Company | null) => void;
}) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'search' | 'create'>('search');

  // Search state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Company[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [role, setRole] = useState<Role>('SPONSOR');
  const [linking, setLinking] = useState<string | null>(null);
  const [linkError, setLinkError] = useState('');

  // Create form state
  const [createName, setCreateName] = useState('');
  const [createWebsite, setCreateWebsite] = useState('');
  const [createContactName, setCreateContactName] = useState('');
  const [createContactEmail, setCreateContactEmail] = useState('');
  const [createRole, setCreateRole] = useState<Role>('SPONSOR');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [duplicates, setDuplicates] = useState<Company[]>([]);
  const [pendingBody, setPendingBody] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!open || mode !== 'search' || !query.trim()) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await sales<{ items: Company[] }>(
          eventId,
          'search?q=' + encodeURIComponent(query.trim())
        );
        if (!cancelled) {
          setResults(data.items);
          setSearching(false);
        }
      } catch {
        if (!cancelled) {
          setSearchError('Could not search companies.');
          setSearching(false);
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, mode, eventId]);

  function close() {
    setOpen(false);
    setMode('search');
    setQuery('');
    setSearching(false);
    setResults([]);
    setSearchError('');
    setLinkError('');
    setCreateName('');
    setCreateWebsite('');
    setCreateContactName('');
    setCreateContactEmail('');
    setCreateError('');
    setDuplicates([]);
    setPendingBody(null);
  }

  async function link(c: Company, selectedRole = role) {
    setLinking(c.id);
    setLinkError('');
    try {
      await sales(eventId, 'link', { companyId: c.id, role: selectedRole });
      onChange(c);
      close();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Could not link company.');
    } finally {
      setLinking(null);
    }
  }

  async function create(allowDuplicate = false) {
    const body: Record<string, unknown> = {
      name: createName.trim(),
      website: createWebsite.trim(),
      role: createRole,
      ...(allowDuplicate && { allowDuplicate: true })
    };
    if (createContactName.trim()) body.contactName = createContactName.trim();
    if (createContactEmail.trim()) body.contactEmail = createContactEmail.trim();

    setCreating(true);
    setCreateError('');
    setDuplicates([]);
    setPendingBody(null);
    try {
      const result = await sales<{ company?: Company; duplicates?: Company[] }>(
        eventId,
        'company',
        body
      );
      if (result.company) {
        onChange(result.company);
        close();
      } else if (result.duplicates?.length) {
        setDuplicates(result.duplicates);
        setPendingBody(body);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create company.');
    } finally {
      setCreating(false);
    }
  }

  async function chooseExisting(c: Company) {
    setDuplicates([]);
    setPendingBody(null);
    setMode('search');
    await link(c, createRole);
  }

  if (!open) {
    return (
      <div className='border-input pointer-coarse:min-h-11 flex min-h-9 items-center gap-2 rounded-lg border px-2.5'>
        {company ? (
          <>
            <IconBuilding size={14} className='text-muted-foreground shrink-0' aria-hidden />
            <div className='min-w-0 flex-1'>
              <span className='text-sm font-medium'>{company.name}</span>
              {company.websiteDomain && (
                <span className='text-muted-foreground ml-2 text-xs'>{company.websiteDomain}</span>
              )}
            </div>
            <Button type='button' variant='ghost' onClick={() => setOpen(true)}>
              Change
            </Button>
          </>
        ) : (
          <>
            <span className='text-muted-foreground flex-1 text-sm'>No company selected</span>
            <Button type='button' variant='outline' onClick={() => setOpen(true)}>
              Select company
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className='border-input space-y-3 rounded-lg border p-3'>
      <div className='flex items-center justify-between gap-2'>
        <div className='flex gap-1'>
          <Button
            type='button'
            variant={mode === 'search' ? 'secondary' : 'ghost'}
            onClick={() => setMode('search')}
          >
            Search
          </Button>
          <Button
            type='button'
            variant={mode === 'create' ? 'secondary' : 'ghost'}
            onClick={() => setMode('create')}
          >
            <IconPlus size={16} />
            New
          </Button>
        </div>
        <Button type='button' variant='ghost' size='icon' aria-label='Close picker' onClick={close}>
          <IconX size={16} />
        </Button>
      </div>

      {mode === 'search' && (
        <>
          <div className='relative'>
            <IconSearch
              size={16}
              className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2'
              aria-hidden
            />
            <Input
              autoFocus
              type='search'
              placeholder='Search by name or website…'
              className='pl-8'
              value={query}
              aria-label='Search companies'
              onChange={(e) => {
                setQuery(e.target.value);
                setSearching(!!e.target.value.trim());
                setResults([]);
                setSearchError('');
              }}
            />
          </div>
          <div>
            <label htmlFor={uid + '-role'} className='mb-1 block text-sm font-medium'>
              Role
            </label>
            <Select
              id={uid + '-role'}
              options={roleOptions}
              value={role}
              onValueChange={(v) => setRole(v as Role)}
            />
          </div>
          {linkError && (
            <p role='alert' className='text-destructive text-sm'>
              {linkError}
            </p>
          )}
          <div className='max-h-56 overflow-y-auto'>
            {searching && (
              <div className='flex justify-center py-4'>
                <Spinner aria-label='Searching' />
              </div>
            )}
            {searchError && (
              <p role='alert' className='text-destructive text-sm'>
                {searchError}
              </p>
            )}
            {!searching && !searchError && query.trim() && results.length === 0 && (
              <p className='text-muted-foreground py-4 text-center text-sm'>No companies found.</p>
            )}
            {!query.trim() && (
              <p className='text-muted-foreground py-4 text-center text-sm'>
                Type to search the directory.
              </p>
            )}
            {results.length > 0 && (
              <ul className='space-y-1.5'>
                {results.map((c) => (
                  <li
                    key={c.id}
                    className='bg-muted flex items-center justify-between gap-3 rounded-lg px-3 py-2'
                  >
                    <div className='min-w-0'>
                      <p className='truncate text-sm font-medium'>{c.name}</p>
                      {c.websiteDomain && (
                        <p className='text-muted-foreground truncate text-xs'>{c.websiteDomain}</p>
                      )}
                    </div>
                    <Button type='button' disabled={!!linking} onClick={() => void link(c)}>
                      {linking === c.id && <Spinner aria-hidden className='mr-1' />}
                      Link
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {mode === 'create' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
          className='space-y-3'
        >
          <fieldset disabled={creating} className='contents'>
            <div className='space-y-1'>
              <label htmlFor={uid + '-cn'} className='block text-sm font-medium'>
                Company name *
              </label>
              <Input
                id={uid + '-cn'}
                required
                autoFocus
                maxLength={160}
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
              />
            </div>
            <div className='space-y-1'>
              <label htmlFor={uid + '-cw'} className='block text-sm font-medium'>
                Website
              </label>
              <Input
                id={uid + '-cw'}
                type='text'
                inputMode='url'
                placeholder='https://'
                maxLength={2048}
                value={createWebsite}
                onChange={(e) => setCreateWebsite(e.target.value)}
              />
            </div>
            <div className='grid grid-cols-2 gap-3'>
              <div className='space-y-1'>
                <label htmlFor={uid + '-ccon'} className='block text-sm font-medium'>
                  Contact name
                </label>
                <Input
                  id={uid + '-ccon'}
                  maxLength={120}
                  value={createContactName}
                  onChange={(e) => setCreateContactName(e.target.value)}
                />
              </div>
              <div className='space-y-1'>
                <label htmlFor={uid + '-cem'} className='block text-sm font-medium'>
                  Contact email
                </label>
                <Input
                  id={uid + '-cem'}
                  type='email'
                  maxLength={254}
                  value={createContactEmail}
                  onChange={(e) => setCreateContactEmail(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label htmlFor={uid + '-cr'} className='mb-1 block text-sm font-medium'>
                Role
              </label>
              <Select
                id={uid + '-cr'}
                options={roleOptions}
                value={createRole}
                onValueChange={(v) => setCreateRole(v as Role)}
              />
            </div>
            {createError && (
              <p role='alert' className='text-destructive text-sm'>
                {createError}
              </p>
            )}
            <div className='flex gap-2'>
              <LoadingButton type='submit' loading={creating}>
                Create company
              </LoadingButton>
              <Button type='button' variant='ghost' onClick={() => setMode('search')}>
                Back to search
              </Button>
            </div>
          </fieldset>
        </form>
      )}

      {duplicates.length > 0 && pendingBody && (
        <DuplicatesDialog
          duplicates={duplicates}
          manager={manager}
          onUseExisting={(c) => void chooseExisting(c)}
          onOverride={() => {
            setDuplicates([]);
            setPendingBody(null);
            void create(true);
          }}
          onCancel={() => {
            setDuplicates([]);
            setPendingBody(null);
          }}
        />
      )}
    </div>
  );
}
