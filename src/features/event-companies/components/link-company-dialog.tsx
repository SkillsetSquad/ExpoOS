'use client';

import { useEffect, useRef, useState } from 'react';
import { CompanyFormSheet } from '@/features/company-directory/company-form-sheet';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { roleOptions, type CompanyRole } from '@/features/companies/components/types';
import { linkEventCompany, searchEventCompanies } from '../api';
import type { SearchCompanyItem } from '../types';
import { RoleBadge } from './role-badge';

interface Props {
  eventId: string;
  open: boolean;
  sponsors?: boolean;
  canCreate?: boolean;
  openerRef: React.RefObject<HTMLButtonElement | null>;
  onLinked: (companyId: string) => void;
  onClose: () => void;
}

export function LinkCompanyDialog({
  eventId,
  open,
  openerRef,
  onLinked,
  onClose,
  sponsors = false,
  canCreate = false
}: Props) {
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchCompanyItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [searchError, setSearchError] = useState('');
  const searchVersion = useRef(0);
  const [selectedRole, setSelectedRole] = useState<CompanyRole>(sponsors ? 'SPONSOR' : 'EXHIBITOR');
  const [linking, setLinking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const version = searchVersion.current;
    const delay = query.trim() ? 300 : 0;
    const timer = setTimeout(async () => {
      if (cancelled || version !== searchVersion.current) return;
      setResults([]);
      setNextCursor(undefined);
      setSearchError('');
      if (!query.trim()) {
        setSearching(false);
        return;
      }
      setSearching(true);
      try {
        const page = await searchEventCompanies(eventId, query.trim());
        if (!cancelled && version === searchVersion.current) {
          setResults(page.items);
          setNextCursor(page.nextCursor);
        }
      } catch {
        if (!cancelled && version === searchVersion.current)
          setSearchError('Could not search companies. Please try again.');
      } finally {
        if (!cancelled && version === searchVersion.current) setSearching(false);
      }
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, eventId, open]);

  async function retrySearch() {
    if (nextCursor) return loadMore();
    const version = searchVersion.current;
    setSearching(true);
    setSearchError('');
    try {
      const page = await searchEventCompanies(eventId, query.trim());
      if (version !== searchVersion.current) return;
      setResults(page.items);
      setNextCursor(page.nextCursor);
    } catch {
      if (version === searchVersion.current) setSearchError('Could not search companies.');
    } finally {
      if (version === searchVersion.current) setSearching(false);
    }
  }

  async function loadMore() {
    if (!nextCursor) return;
    const version = searchVersion.current;
    setSearching(true);
    setSearchError('');
    try {
      const page = await searchEventCompanies(eventId, query.trim(), nextCursor);
      if (version !== searchVersion.current) return;
      setResults((previous) => [...previous, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch {
      if (version === searchVersion.current) {
        setNextCursor(undefined);
        setSearchError('Results changed. Reload the search.');
      }
    } finally {
      if (version === searchVersion.current) setSearching(false);
    }
  }

  function resetSearch() {
    searchVersion.current++;
    setQuery('');
    setResults([]);
    setNextCursor(undefined);
    setSearchError('');
    setSearching(false);
    setError(null);
  }

  function close() {
    resetSearch();
    onClose();
  }

  async function handleLink(company: Pick<SearchCompanyItem, 'id' | 'link'>, created = false) {
    setLinking(company.id);
    setError(null);
    try {
      await linkEventCompany(
        eventId,
        company.id,
        company.link ? 'BOTH' : selectedRole,
        company.link?.revision
      );
      resetSearch();
      onLinked(company.id);
    } catch (err) {
      setError(
        (created ? 'Company saved. Search for it to retry adding the sponsor. ' : '') +
          (err instanceof Error ? err.message : 'Failed to link company')
      );
    } finally {
      setLinking(null);
    }
  }

  return (
    <>
      {canCreate && (
        <CompanyFormSheet
          open={creating}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            void handleLink({ id, link: null }, true);
          }}
        />
      )}
      <Sheet open={open && !creating} onOpenChange={(nextOpen) => !nextOpen && close()}>
        <SheetContent
          className='overflow-y-auto sm:max-w-md'
          finalFocus={() => (openerRef.current?.isConnected ? openerRef.current : false)}
        >
          <SheetHeader>
            <SheetTitle>{sponsors ? 'Add sponsor' : 'Link a company'}</SheetTitle>
            <SheetDescription>Search the shared company directory.</SheetDescription>
          </SheetHeader>
          <div className='p-4 space-y-3'>
            {canCreate && (
              <Button variant='outline' disabled={!!linking} onClick={() => setCreating(true)}>
                Create new company
              </Button>
            )}
            <div className='relative'>
              <Icons.search
                aria-hidden
                className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2'
              />
              <Input
                autoFocus
                type='search'
                aria-label='Search companies'
                placeholder='Search by name or website…'
                className='pl-8'
                value={query}
                onChange={(e) => {
                  searchVersion.current++;
                  setResults([]);
                  setNextCursor(undefined);
                  setSearchError('');
                  setSearching(true);
                  setQuery(e.target.value);
                }}
              />
            </div>

            <div>
              <label htmlFor='link-role' className='mb-1 block text-sm font-medium'>
                Default role
              </label>
              <Select
                id='link-role'
                value={selectedRole}
                onValueChange={(v) => setSelectedRole(v as CompanyRole)}
                options={
                  sponsors ? roleOptions.filter((o) => o.value !== 'EXHIBITOR') : roleOptions
                }
              />
            </div>

            {error && (
              <p role='alert' className='text-destructive text-sm'>
                {error}
              </p>
            )}

            <div className='min-h-24 max-h-72 overflow-y-auto'>
              {searching && (
                <div className='flex justify-center py-6'>
                  <Icons.spinner
                    aria-label='Searching'
                    className='text-muted-foreground size-5 animate-spin'
                  />
                </div>
              )}

              {searchError && (
                <div role='alert' className='text-destructive text-sm'>
                  {searchError}{' '}
                  <Button variant='ghost' onClick={() => void retrySearch()}>
                    Retry
                  </Button>
                </div>
              )}

              {!searching && !searchError && query.trim() && results.length === 0 && (
                <p className='text-muted-foreground py-6 text-center text-sm'>
                  No companies found.
                </p>
              )}

              {results.length > 0 && (
                <ul className='space-y-1.5'>
                  {results.map((company) => (
                    <li
                      key={company.id}
                      className='bg-muted flex items-center justify-between gap-3 rounded-lg px-3 py-2'
                    >
                      <div className='min-w-0'>
                        <p className='truncate text-sm font-medium'>{company.name}</p>
                        {company.websiteDomain && (
                          <p className='text-muted-foreground truncate text-xs'>
                            {company.websiteDomain}
                          </p>
                        )}
                      </div>
                      <div className='flex shrink-0 items-center gap-2'>
                        {sponsors && company.link?.role === 'EXHIBITOR' ? (
                          <div className='flex flex-col items-end'>
                            <RoleBadge role={company.link.role} />
                            <Button disabled={!!linking} onClick={() => void handleLink(company)}>
                              Add sponsor role
                            </Button>
                          </div>
                        ) : company.link ? (
                          <>
                            <RoleBadge role={company.link.role} />
                            <span className='text-muted-foreground text-xs'>Linked</span>
                          </>
                        ) : (
                          <Button disabled={!!linking} onClick={() => void handleLink(company)}>
                            {linking === company.id ? (
                              <Icons.spinner aria-hidden className='mr-1 size-3.5 animate-spin' />
                            ) : null}
                            {sponsors ? 'Add sponsor' : 'Link'}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {nextCursor && !searching && (
                <Button variant='outline' onClick={() => void loadMore()}>
                  Load more
                </Button>
              )}

              {!query.trim() && (
                <p className='text-muted-foreground py-6 text-center text-sm'>
                  Type to search the company directory.
                </p>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
