'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { listCompanies } from './api';
import type { CompanySummary } from './types';
import { CompanyFormSheet } from './company-form-sheet';

type Filters = {
  q: string;
  industry: string;
  country: string;
  status: 'active' | 'archived' | 'all';
};

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
  { value: 'all', label: 'All' }
];

export function DirectoryView() {
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>({
    q: '',
    industry: '',
    country: '',
    status: 'active'
  });
  const [items, setItems] = useState<CompanySummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestVersion = useRef(0);

  const load = useCallback(async (f: Filters, version: number, after?: string) => {
    const params: Record<string, string> = { status: f.status };
    if (f.q.trim()) params.q = f.q.trim();
    if (f.industry) params.industry = f.industry;
    if (f.country) params.country = f.country;
    if (after) params.after = after;
    try {
      const res = await listCompanies(params);
      if (version !== requestVersion.current) return;
      if (after) {
        setItems((prev) => [...prev, ...res.items]);
      } else {
        setItems(res.items);
      }
      setNextCursor(res.nextCursor);
      setError('');
    } catch {
      if (version === requestVersion.current) setError('Could not load companies. Try refreshing.');
    }
  }, []);

  // Initial + filter-change load with debounce on q
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const version = requestVersion.current;
    debounceRef.current = setTimeout(() => {
      setLoading(true);
      setItems([]);
      setNextCursor(undefined);
      void load(filters, version).finally(() => {
        if (version === requestVersion.current) setLoading(false);
      });
    }, 250);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [filters, load]);

  function set<K extends keyof Filters>(key: K, value: Filters[K]) {
    requestVersion.current++;
    setLoading(true);
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    const version = requestVersion.current;
    await load(filters, version, nextCursor).finally(() => setLoadingMore(false));
  }

  function onCreated(id: string) {
    setCreateOpen(false);
    router.push('/admin/dashboard/companies/' + id);
  }

  const hasFilters =
    filters.q || filters.industry || filters.country || filters.status !== 'active';

  return (
    <main className='space-y-5 p-4 md:p-6'>
      <PageHeader
        title='Companies'
        description='Sponsors, exhibitors and partners across all events.'
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Icons.add aria-hidden />
            Add company
          </Button>
        }
      />

      {/* Filter bar */}
      <div className='flex flex-wrap items-center gap-2'>
        <div className='relative w-full sm:w-72'>
          <Icons.search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2'
          />
          <Input
            type='search'
            placeholder='Company name or website'
            aria-label='Search companies'
            value={filters.q}
            onChange={(e) => set('q', e.target.value)}
            className='pl-8'
          />
        </div>
        <Input
          placeholder='Industry'
          aria-label='Filter by industry'
          value={filters.industry}
          onChange={(e) => set('industry', e.target.value)}
          className='w-36'
        />
        <Input
          placeholder='Country'
          aria-label='Filter by country'
          value={filters.country}
          onChange={(e) => set('country', e.target.value)}
          className='w-32'
        />
        <div className='w-32'>
          <Select
            aria-label='Status filter'
            value={filters.status}
            onValueChange={(v) => set('status', v as Filters['status'])}
            options={STATUS_OPTIONS}
          />
        </div>
        {hasFilters && (
          <Button
            variant='ghost'
            onClick={() => {
              requestVersion.current++;
              setLoading(true);
              setFilters({ q: '', industry: '', country: '', status: 'active' });
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {/* Error */}
      {error && (
        <p role='alert' className='text-destructive rounded-lg border border-dashed p-4 text-sm'>
          {error}{' '}
          <Button
            variant='ghost'
            onClick={() => {
              requestVersion.current++;
              setLoading(true);
              setFilters((previous) => ({ ...previous }));
            }}
          >
            Reload results
          </Button>
        </p>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className='space-y-2'>
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className='h-14 w-full rounded-xl' />
          ))}
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && items.length === 0 && (
        <p className='rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground'>
          {hasFilters
            ? 'No companies match those filters.'
            : 'No companies yet. Add the first one.'}
        </p>
      )}

      {/* Table — desktop */}
      {!loading && items.length > 0 && (
        <>
          <div className='hidden overflow-hidden rounded-xl border bg-card md:block'>
            <Table>
              <TableHeader className='bg-muted'>
                <TableRow>
                  <TableHead className='pl-4 font-semibold'>Company</TableHead>
                  <TableHead className='font-semibold'>Industry</TableHead>
                  <TableHead className='font-semibold'>Country</TableHead>
                  <TableHead className='font-semibold'>Manager</TableHead>
                  <TableHead className='font-semibold text-right pr-4'>Events · Contacts</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((co) => (
                  <TableRow key={co.id} className='group'>
                    <TableCell className='pl-4 py-2.5'>
                      <div className='flex items-center gap-2.5'>
                        {co.logoUrl ? (
                          <Image
                            unoptimized
                            src={co.logoUrl}
                            alt=''
                            width={32}
                            height={32}
                            className='size-8 rounded-md object-contain border bg-muted shrink-0'
                          />
                        ) : (
                          <span className='size-8 rounded-md border bg-muted flex items-center justify-center shrink-0'>
                            <Icons.building aria-hidden className='size-4 text-muted-foreground' />
                          </span>
                        )}
                        <div className='min-w-0'>
                          <Link
                            href={'/admin/dashboard/companies/' + co.id}
                            className='font-semibold text-foreground hover:text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm'
                          >
                            {co.name}
                          </Link>
                          {co.website && (
                            <div className='text-muted-foreground text-xs truncate'>
                              {co.website.replace(/^https?:\/\//, '')}
                            </div>
                          )}
                        </div>
                        {co.archivedAt && (
                          <span className='ml-1 rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground shrink-0'>
                            Archived
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className='text-sm'>{co.industry ?? '—'}</TableCell>
                    <TableCell className='text-sm'>{co.country ?? '—'}</TableCell>
                    <TableCell className='text-sm'>
                      {co.manager ? (
                        co.manager.user.name
                      ) : (
                        <span className='text-muted-foreground'>—</span>
                      )}
                    </TableCell>
                    <TableCell className='text-right pr-4 tabular-nums text-sm text-muted-foreground'>
                      {co.counts.events} · {co.counts.contacts}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Card list — mobile */}
          <ul className='space-y-2 md:hidden'>
            {items.map((co) => (
              <li key={co.id}>
                <Link
                  href={'/admin/dashboard/companies/' + co.id}
                  className='flex gap-3 rounded-xl border bg-card p-3 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                >
                  {co.logoUrl ? (
                    <Image
                      unoptimized
                      src={co.logoUrl}
                      alt=''
                      width={40}
                      height={40}
                      className='size-10 rounded-md object-contain border bg-muted shrink-0'
                    />
                  ) : (
                    <span className='size-10 rounded-md border bg-muted flex items-center justify-center shrink-0'>
                      <Icons.building aria-hidden className='size-4 text-muted-foreground' />
                    </span>
                  )}
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-1.5'>
                      <span className='font-semibold truncate'>{co.name}</span>
                      {co.archivedAt && (
                        <span className='rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground shrink-0'>
                          Archived
                        </span>
                      )}
                    </div>
                    <div className='text-muted-foreground text-xs truncate'>
                      {[co.industry, co.country].filter(Boolean).join(' · ') ||
                        co.website?.replace(/^https?:\/\//, '')}
                    </div>
                  </div>
                  <div className='text-muted-foreground text-xs text-right shrink-0 tabular-nums pt-0.5'>
                    {co.counts.events}ev · {co.counts.contacts}ct
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          {nextCursor && (
            <div className='flex justify-center pt-2'>
              <Button variant='outline' onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? (
                  <Icons.spinner aria-hidden className='animate-spin mr-1.5 size-4' />
                ) : null}
                Load more
              </Button>
            </div>
          )}
        </>
      )}

      <CompanyFormSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={onCreated}
      />
    </main>
  );
}
