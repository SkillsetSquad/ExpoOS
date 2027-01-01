'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api-client';
import { eventPath } from '@/features/workspace/model';
import { request, personPath, type Directory as DirectoryData, type Person } from './api';
import { DirectoryFilters, defaultFilters, filterQuery, type Filters } from './directory-filters';
import { DirectoryList } from './directory-list';

// Each panel is downloaded the first time it opens.
const Editor = dynamic(() => import('./editor'));
const Merge = dynamic(() => import('./merge'));
const ImportPanel = dynamic(() => import('./import-panel'));
const Register = dynamic(() => import('./register'));

export default function Directory({
  target,
  initial
}: {
  /** The event one attendee is being picked for, if any. */
  target: string;
  initial: DirectoryData;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const version = useRef(0);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Map<string, Person>>(new Map());
  const [panel, setPanel] = useState<'add' | 'import' | 'merge' | 'register' | null>(null);

  const load = useCallback(() => {
    const n = ++version.current;
    request<DirectoryData>('list?' + filterQuery(filters, page))
      .then((loaded) => {
        if (n !== version.current) return;
        setData(loaded);
        setError('');
      })
      .catch(() => {
        if (n === version.current) setError('Failed to load attendees.');
      });
  }, [filters, page]);

  useEffect(() => {
    const timer = setTimeout(load, 120);
    return () => clearTimeout(timer);
  }, [load]);

  function changeFilters(changed: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...changed }));
    setPage(1);
  }

  function toggle(person: Person) {
    setSelected((previous) => {
      const next = new Map(target && !previous.has(person.id) ? [] : previous);
      if (next.has(person.id)) next.delete(person.id);
      else next.set(person.id, person);
      return next;
    });
  }

  function togglePage(checked: boolean) {
    setSelected((previous) => {
      const next = new Map(previous);
      for (const person of data.items)
        if (checked) next.set(person.id, person);
        else next.delete(person.id);
      return next;
    });
  }

  // Fetched rather than navigated to, so a refusal shows here instead of replacing the page.
  async function exportAs(format: 'csv' | 'xlsx') {
    setExporting(true);
    setError('');
    try {
      const response = await apiRequest(
        `/attendees/export?${filterQuery(filters, 1)}&format=${format}`
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || 'Export failed.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `attendees.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  }

  const destination = data.events.find((event) => event.id === target);
  const chosen = [...selected.values()];
  const totalPages = Math.ceil(data.total / 25);
  const close = () => setPanel(null);

  return (
    <PageShell
      title='Attendees'
      description={
        destination
          ? 'Select one attendee to register for ' + destination.name
          : 'Attendees across all events'
      }
      actions={
        <div className='flex flex-wrap gap-2'>
          {target ? (
            <>
              <Button variant='outline' onClick={() => router.push('/admin/dashboard/attendees')}>
                Cancel
              </Button>
              <Button
                disabled={!destination || chosen.length !== 1}
                onClick={() => setPanel('register')}
              >
                Register
              </Button>
            </>
          ) : (
            <>
              <Button variant='outline' onClick={() => setPanel('import')}>
                Import
              </Button>
              <Button variant='outline' disabled={exporting} onClick={() => exportAs('csv')}>
                Export CSV
              </Button>
              <Button variant='outline' disabled={exporting} onClick={() => exportAs('xlsx')}>
                Export XLSX
              </Button>
              {chosen.length === 2 && (
                <Button variant='outline' onClick={() => setPanel('merge')}>
                  Merge 2 Selected
                </Button>
              )}
              <Button onClick={() => setPanel('add')}>+ Add Attendee</Button>
            </>
          )}
        </div>
      }
    >
      <DirectoryFilters
        filters={filters}
        events={data.events}
        sources={data.sources}
        onChange={changeFilters}
      />
      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      )}
      <p className='text-muted-foreground text-sm'>
        {data.total} attendee{data.total !== 1 ? 's' : ''}
        {chosen.length > 0 && ` · ${chosen.length} selected`}
      </p>
      <DirectoryList
        items={data.items}
        selected={selected}
        onToggle={toggle}
        onToggleAll={target ? undefined : togglePage}
      />
      {totalPages > 1 && (
        <div className='flex items-center justify-center gap-2'>
          <Button variant='outline' disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className='text-muted-foreground text-sm'>
            Page {page} of {totalPages}
          </span>
          <Button variant='outline' disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}

      {panel === 'register' && destination && chosen.length === 1 && (
        <Register
          person={chosen[0]}
          events={[destination]}
          onClose={close}
          onSaved={() => router.push(eventPath(destination.id, 'attendees'))}
        />
      )}
      {panel === 'add' && (
        <Editor
          events={data.events}
          onClose={close}
          onSaved={(id) => {
            close();
            router.push(personPath(id));
          }}
        />
      )}
      {panel === 'merge' && chosen.length === 2 && (
        <Merge
          left={chosen[0]}
          right={chosen[1]}
          onClose={close}
          onSaved={(id) => {
            close();
            setSelected(new Map());
            router.push(personPath(id));
          }}
        />
      )}
      {panel === 'import' && <ImportPanel onClose={close} onSaved={load} />}
    </PageShell>
  );
}
