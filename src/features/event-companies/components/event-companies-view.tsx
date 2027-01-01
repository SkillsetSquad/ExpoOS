'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { eventEditPath } from '@/features/workspace/model';
import { Icons } from '@/components/icons';
import { PageHeader } from '@/components/layout/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import type { CompanyRole, PagedResult } from '@/features/companies/components/types';
import { fetchEventCompanies } from '../api';
import type { EventCompanyListItem } from '../types';
import { EventCompanyDetail } from './event-company-detail';
import { LinkCompanyDialog } from './link-company-dialog';
import { RoleBadge } from './role-badge';

// #14 — Today/Yesterday are determined by local calendar day, not by a
// rolling ±24-hour window (which breaks on DST change days).
//
// Calendar day boundaries use new Date(y, m, d±n) so the JS engine applies
// local DST rules at each boundary, avoiding the classic +86_400_000 ms bug
// where "tomorrow" can land on the wrong calendar day during a fall-back hour.
//
// The integer-day difference is computed by converting each local date to a
// UTC epoch built from its local year/month/day components (Date.UTC).
// Because both sides are treated as plain calendar dates (no time, no TZ
// offset), the subtraction is always an exact multiple of 86_400_000 ms and
// is unaffected by DST.
function localDayUtcEpoch(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

function formatRelativeDate(iso: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  const now = new Date();

  // Calendar-day boundaries in local time — DST-safe.
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const todayStart = new Date(y, m, d);
  const tomorrowStart = new Date(y, m, d + 1);
  const yesterdayStart = new Date(y, m, d - 1);

  if (date >= tomorrowStart) {
    // Future date — show absolute so it is unambiguous.
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
  if (date >= todayStart) return 'Today';
  if (date >= yesterdayStart) return 'Yesterday';

  // Integer-day difference via UTC epoch of local y/m/d components.
  const daysDiff = (localDayUtcEpoch(now) - localDayUtcEpoch(date)) / 86_400_000;
  if (daysDiff < 30) return `${daysDiff}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface Props {
  eventId: string;
  eventName: string;
  isManager: boolean;
  sponsors?: boolean;
  /** The server's unfiltered first page. */
  initial: PagedResult<EventCompanyListItem>;
}

function packageSummary(company: EventCompanyListItem) {
  return (
    company.link.assignments
      ?.map((a) => (a.units > 1 ? a.name + ' × ' + a.units : a.name))
      .join(', ') || '—'
  );
}
function status(company: EventCompanyListItem) {
  if (company.archivedAt) return 'Archived';
  return company.link.assignments?.length ? 'Confirmed' : 'No package';
}

export function EventCompaniesView({
  eventId,
  eventName,
  isManager,
  sponsors = false,
  initial
}: Props) {
  const [companies, setCompanies] = useState(initial.items);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  // Incrementing this triggers a re-fetch (used by retry and after linking).
  const [refreshKey, setRefreshKey] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const [showLink, setShowLink] = useState(false);
  const requestVersion = useRef(0);
  const linkOpenerRef = useRef<HTMLButtonElement | null>(null);

  // Single effect handles both initial load and debounced search re-fetches.
  // All setState calls happen inside the setTimeout callback, never synchronously
  // in the effect body, satisfying the react/set-state-in-effect rule.
  useEffect(() => {
    let cancelled = false;
    const version = requestVersion.current;
    // No debounce for the initial/refresh fetch; 300 ms for user typing.
    const delay = search ? 300 : 0;
    const timer = setTimeout(async () => {
      try {
        const page = await fetchEventCompanies(eventId, {
          q: search.trim() || undefined,
          sponsors
        });
        if (!cancelled && version === requestVersion.current) {
          setCompanies(page.items);
          setNextCursor(page.nextCursor);
          setFetchError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled && version === requestVersion.current) {
          setFetchError(err instanceof Error ? err.message : 'Failed to load companies');
          setLoading(false);
        }
      }
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // refreshKey lets external actions (retry, link) re-trigger without changing search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, search, refreshKey, sponsors]);

  async function loadMore() {
    if (!nextCursor || loading) return;
    setLoadingMore(true);
    const version = requestVersion.current;
    try {
      const page = await fetchEventCompanies(eventId, {
        q: search.trim() || undefined,
        sponsors,
        after: nextCursor
      });
      if (version !== requestVersion.current) return;
      setCompanies((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch {
      if (version === requestVersion.current) setFetchError('Could not load more companies.');
    } finally {
      setLoadingMore(false);
    }
  }

  function openDetail(id: string) {
    setOpenId(id);
    setLastId(id);
  }

  function handleLinked(companyId: string) {
    // Opening the company detail moves focus to that sheet.
    linkOpenerRef.current = null;
    setShowLink(false);
    requestVersion.current++;
    setRefreshKey((k) => k + 1);
    openDetail(companyId);
  }

  function handleRoleChange(companyId: string, role: CompanyRole, revision: number) {
    setCompanies((prev) =>
      prev.map((c) => (c.id === companyId ? { ...c, link: { ...c.link, role, revision } } : c))
    );
  }

  // Only the loaded pages are counted, so say when there are more.
  const shown = companies.length + (nextCursor ? '+' : '');

  return (
    <main className='space-y-5 p-4 md:p-6'>
      <PageHeader
        title={sponsors ? 'Sponsors' : 'Companies'}
        description={sponsors ? eventName : `Companies linked to ${eventName}.`}
        actions={
          <div className='flex flex-wrap gap-2'>
            {sponsors && isManager && (
              <Link
                className={buttonVariants({ variant: 'outline' })}
                href={eventEditPath(eventId) + '#packages'}
              >
                Browse packages
              </Link>
            )}
            <Button
              onClick={(event) => {
                linkOpenerRef.current = event.currentTarget;
                setShowLink(true);
              }}
            >
              <Icons.add aria-hidden className='mr-1.5 size-4' />
              {sponsors ? 'Add sponsor' : 'Link company'}
            </Button>
          </div>
        }
      />

      <div className='flex flex-wrap items-center gap-3'>
        <div className='relative w-full sm:w-72'>
          <Icons.search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2'
          />
          <Input
            type='search'
            aria-label={sponsors ? 'Search sponsors' : 'Search linked companies'}
            placeholder={sponsors ? 'Search sponsors…' : 'Search companies…'}
            className='pl-8'
            value={search}
            onChange={(e) => {
              requestVersion.current++;
              setLoading(true);
              setSearch(e.target.value);
            }}
          />
        </div>
        <p aria-live='polite' className='text-muted-foreground text-sm'>
          {loading
            ? 'Loading…'
            : sponsors
              ? `${shown} sponsor${shown === '1' ? '' : 's'}`
              : `${shown} compan${shown === '1' ? 'y' : 'ies'}`}
        </p>
        {search && (
          <Button
            variant='ghost'
            onClick={() => {
              requestVersion.current++;
              setLoading(true);
              setSearch('');
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {fetchError && (
        <div
          role='alert'
          className='text-destructive rounded-lg border border-dashed p-6 text-center text-sm'
        >
          {fetchError}
          <Button
            variant='ghost'
            className='ml-2'
            onClick={() => {
              requestVersion.current++;
              setLoading(true);
              setRefreshKey((k) => k + 1);
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {!loading && !fetchError && companies.length === 0 && (
        <div className='rounded-xl border border-dashed p-10 text-center'>
          <Icons.building aria-hidden className='text-muted-foreground mx-auto mb-3 size-8' />
          <p className='text-sm font-medium'>
            {sponsors
              ? search
                ? 'No sponsors match your search.'
                : 'No sponsors yet.'
              : search
                ? 'No companies match your search.'
                : 'No companies linked to this event yet.'}
          </p>
          {!search && (
            <Button
              className='mt-4'
              onClick={(event) => {
                linkOpenerRef.current = event.currentTarget;
                setShowLink(true);
              }}
            >
              {sponsors ? 'Add first sponsor' : 'Link the first company'}
            </Button>
          )}
        </div>
      )}

      {companies.length > 0 && (
        <>
          {/* Desktop table */}
          <div className='bg-card hidden overflow-hidden rounded-xl border md:block'>
            <Table>
              <TableHeader className='bg-muted'>
                <TableRow>
                  <TableHead className='pl-4 font-semibold'>Company</TableHead>
                  <TableHead className='font-semibold'>Role</TableHead>
                  {sponsors ? (
                    <>
                      <TableHead className='font-semibold'>Package</TableHead>
                      <TableHead className='font-semibold'>Status</TableHead>
                    </>
                  ) : (
                    <TableHead className='font-semibold'>Last activity</TableHead>
                  )}
                  <TableHead className='sr-only'>Open detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {companies.map((company) => (
                  <TableRow
                    key={company.id}
                    className='cursor-pointer'
                    onClick={() => openDetail(company.id)}
                  >
                    <TableCell className='py-2.5 pl-4'>
                      <button
                        type='button'
                        className='focus-visible:ring-ring rounded-sm text-left font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-3'
                      >
                        {company.name}
                      </button>
                      {company.website && (
                        <div className='text-muted-foreground text-xs'>
                          {company.website.replace(/^https?:\/\//, '')}
                        </div>
                      )}
                      {!sponsors && company.archivedAt && (
                        <span className='text-muted-foreground text-xs'> · Archived</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <RoleBadge role={company.link.role} />
                    </TableCell>
                    {sponsors ? (
                      <>
                        <TableCell className='max-w-64 whitespace-normal break-words'>
                          {packageSummary(company)}
                        </TableCell>
                        <TableCell>{status(company)}</TableCell>
                      </>
                    ) : (
                      <TableCell className='text-muted-foreground text-sm'>
                        {formatRelativeDate(company.lastInteractionAt) ?? '—'}
                      </TableCell>
                    )}
                    <TableCell />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile cards */}
          <ul className='space-y-2 md:hidden'>
            {companies.map((company) => (
              <li key={company.id}>
                <button
                  type='button'
                  onClick={() => openDetail(company.id)}
                  className='bg-card focus-visible:ring-ring w-full space-y-1.5 rounded-xl border p-3 text-left outline-none focus-visible:ring-3'
                >
                  <span className='flex items-start justify-between gap-2'>
                    <span className='truncate font-semibold'>{company.name}</span>
                    <RoleBadge role={company.link.role} />
                  </span>
                  {company.website && (
                    <span className='text-muted-foreground block truncate text-xs'>
                      {company.website.replace(/^https?:\/\//, '')}
                    </span>
                  )}
                  {/* #13 — same archived label as desktop */}
                  {!sponsors && company.archivedAt && (
                    <span className='text-muted-foreground block text-xs'>Archived</span>
                  )}
                  {sponsors ? (
                    <span className='text-muted-foreground block text-sm break-words'>
                      {!!company.link.assignments?.length && packageSummary(company) + ' · '}
                      {status(company)}
                    </span>
                  ) : (
                    company.lastInteractionAt && (
                      <span className='text-muted-foreground block text-xs'>
                        Last activity: {formatRelativeDate(company.lastInteractionAt)}
                      </span>
                    )
                  )}
                </button>
              </li>
            ))}
          </ul>

          {nextCursor && !loading && (
            <div className='flex justify-center pt-2'>
              <Button variant='outline' disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}

      {/* Detail sheet */}
      <EventCompanyDetail
        allowProfileEdit={sponsors}
        eventId={eventId}
        companyId={openId}
        lastCompanyId={lastId}
        isManager={isManager}
        onClose={() => {
          setOpenId(null);
          if (sponsors) {
            requestVersion.current++;
            setRefreshKey((k) => k + 1);
          }
        }}
        onRoleChange={handleRoleChange}
        onInteractionSaved={(savedCompanyId, occurredAt) => {
          // #8 — update only the affected row's timestamp in-place using the
          // server-confirmed occurredAt from the saved entry. Use the newer of
          // the existing timestamp and the saved one so an older backdated entry
          // never overwrites a more recent one. No pages are reset and no rows
          // are added or removed — only the timestamp of the matching row changes.
          setCompanies((prev) =>
            prev.map((c) => {
              if (c.id !== savedCompanyId) return c;
              const existing = c.lastInteractionAt;
              const next = !existing || occurredAt > existing ? occurredAt : existing;
              return { ...c, lastInteractionAt: next };
            })
          );
        }}
      />

      <LinkCompanyDialog
        eventId={eventId}
        sponsors={sponsors}
        canCreate={sponsors && isManager}
        open={showLink}
        openerRef={linkOpenerRef}
        onLinked={handleLinked}
        onClose={() => setShowLink(false)}
      />
    </main>
  );
}
