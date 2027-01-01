'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { PipelineRoad } from './pipeline-road';
import { PageShell } from '@/components/layout/page-shell';
import { eventLocal, stageTotals, thousandths } from '@/features/sales/values';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchSelect } from '@/components/ui/search-select';
import { DatePicker } from '@/components/ui/date-picker';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/features/workspace/components/forms';
import { DealSheet } from '@/features/sales/deal-sheet';
import { SalesSettings } from '@/features/sales/settings';
import { sales, type Pipeline, type Deal, type Stage } from '@/features/sales/api';

const choice = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name });
function money(currency: string, amount: string) {
  return currency + ' ' + amount;
}
function dueBucket(dueAt: string | null, zone: string) {
  if (!dueAt) return 'none';
  const now = new Date();
  if (new Date(dueAt) < now) return 'late';
  return eventLocal(dueAt, zone).slice(0, 10) === eventLocal(now.toISOString(), zone).slice(0, 10)
    ? 'today'
    : 'upcoming';
}
type Filters = {
  scope: 'all' | 'my';
  q: string;
  stageId: string;
  personId: string;
  packageId: string;
  due: '' | 'late' | 'today' | 'upcoming' | 'none';
  from: string;
  to: string;
};

export function LeadsView({ eventId }: { eventId: string }) {
  const query = useSearchParams().toString();
  return <LeadsContent key={query} eventId={eventId} query={query} />;
}

function LeadsContent({ eventId, query }: { eventId: string; query: string }) {
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [sheet, setSheet] = useState<{ deal: Deal | null } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<Pipeline | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ deal: Deal; stage: Stage } | null>(null);
  const [reasonId, setReasonId] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'name', dir: 1 });
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState<Filters>(() => {
    const sp = new URLSearchParams(query);
    return {
      scope: sp.get('scope') === 'my' ? 'my' : 'all',
      q: sp.get('q') || '',
      stageId: sp.get('stageId') || sp.get('stage') || '',
      personId: sp.get('personId') || '',
      packageId: sp.get('packageId') || '',
      due: (sp.get('due') as Filters['due']) || '',
      from: sp.get('from') || '',
      to: sp.get('to') || ''
    };
  });

  function changeFilters(fn: (f: Filters) => Filters) {
    setPage(0);
    setFilters(fn);
  }
  const load = useCallback(
    () =>
      sales<Pipeline>(eventId, 'pipeline')
        .then((p) => {
          setPipeline(p);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [eventId]
  );
  useEffect(() => {
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  if (error && !pipeline)
    return (
      <div role='alert' className='bg-card border rounded-xl p-4 text-muted-foreground'>
        {error}
      </div>
    );
  if (!pipeline)
    return (
      <div className='bg-card border rounded-xl p-4 text-muted-foreground'>Loading Sales CRM…</div>
    );

  const { stages, deals, timezone } = pipeline;
  const openStages = stages.filter((s) => s.outcome === 'OPEN');
  const stageName = (id: string) => stages.find((s) => s.id === id)?.name || '';
  const packages = Array.from(
    new Map(deals.filter((d) => d.proposal).map((d) => [d.proposal!.packageId, d.proposal!.name])),
    ([id, name]) => ({ id, name })
  );

  const matches = (d: Deal, useStage: boolean) => {
    if (filters.scope === 'my' && d.salespersonId !== pipeline.memberId) return false;
    if (filters.q) {
      const q = filters.q.toLowerCase();
      if (![d.name, d.companyName, d.contactName || ''].some((v) => v.toLowerCase().includes(q)))
        return false;
    }
    if (useStage && filters.stageId && d.stageId !== filters.stageId) return false;
    if (filters.personId && d.salespersonId !== filters.personId) return false;
    if (filters.packageId && d.proposal?.packageId !== filters.packageId) return false;
    if (filters.due && dueBucket(d.dueAt, timezone) !== filters.due) return false;
    if (filters.from && (!d.expectedClose || d.expectedClose < filters.from)) return false;
    if (filters.to && (!d.expectedClose || d.expectedClose > filters.to)) return false;
    return true;
  };
  const boardDeals = deals.filter((d) => matches(d, false));
  const listDeals = deals.filter((d) => matches(d, true));
  const closed = listDeals.filter(
    (d) => stages.find((s) => s.id === d.stageId)?.outcome !== 'OPEN'
  );

  const sorted = (() => {
    const arr = [...listDeals];
    arr.sort((a, b) => {
      let av: string | bigint, bv: string | bigint;
      if (sort.k === 'value') {
        if (a.currency !== b.currency) return sort.dir * a.currency.localeCompare(b.currency);
        av = thousandths(a.value);
        bv = thousandths(b.value);
      } else {
        const field = (d: Deal) =>
          sort.k === 'stageId'
            ? stageName(d.stageId)
            : sort.k === 'proposal'
              ? d.proposal?.name || ''
              : String(d[sort.k as keyof Deal] ?? '');
        av = field(a);
        bv = field(b);
      }
      return av < bv ? -sort.dir : av > bv ? sort.dir : 0;
    });
    return arr;
  })();
  const size = 15,
    pages = Math.max(1, Math.ceil(sorted.length / size));
  const currentPage = Math.min(page, pages - 1);
  const pageDeals = sorted.slice(currentPage * size, currentPage * size + size);

  const commitMove = async (deal: Deal, stageId: string, reason?: string) => {
    try {
      await sales(eventId, 'move', {
        id: deal.id,
        revision: deal.revision,
        stageId,
        reasonId: reason
      });
      setMoveTarget(null);
      setSheet(null);
      setReasonId('');
      await load();
    } catch (e) {
      setMoveTarget(null);
      setError(e instanceof Error ? e.message : 'Unable to move deal.');
    }
  };
  const requestMove = (deal: Deal, stage: Stage) => {
    if (stage.id === deal.stageId) return;
    if (stage.outcome === 'OPEN') commitMove(deal, stage.id);
    else {
      setReasonId('');
      setMoveTarget({ deal, stage });
    }
  };
  const moveByOffset = (deal: Deal, dir: number) => {
    const i = openStages.findIndex((s) => s.id === deal.stageId);
    const t = openStages[i + dir];
    if (t) requestMove(deal, t);
  };

  const stageDialogs = (
    <>
      {moveTarget && moveTarget.stage.outcome === 'LOST' && (
        <LostDialog
          deal={moveTarget.deal}
          reasons={pipeline.reasons}
          reasonId={reasonId}
          setReasonId={setReasonId}
          onCancel={() => setMoveTarget(null)}
          onConfirm={() => commitMove(moveTarget.deal, moveTarget.stage.id, reasonId)}
        />
      )}
      {moveTarget && moveTarget.stage.outcome === 'WON' && (
        <ConfirmDialog
          title={`Mark “${moveTarget.deal.name}” won?`}
          description={`Moves to ${moveTarget.stage.name}.`}
          confirmLabel='Mark won'
          onConfirm={() => commitMove(moveTarget.deal, moveTarget.stage.id)}
          onCancel={() => setMoveTarget(null)}
        />
      )}
    </>
  );

  return (
    <PageShell
      title='Sales CRM'
      className='min-w-0 max-w-full'
      actions={
        <div className='flex flex-wrap gap-2'>
          <div className='flex border rounded-xl overflow-hidden'>
            {(['board', 'list'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`px-4 h-11 capitalize ${view === v ? 'bg-selected text-selected-foreground' : 'bg-card'}`}
              >
                {v}
              </button>
            ))}
          </div>
          <Button className='h-11' onClick={() => setSheet({ deal: null })}>
            New deal
          </Button>
          {pipeline.manager && (
            <Button variant='ghost' className='h-11' onClick={() => setSettingsOpen(pipeline)}>
              Settings
            </Button>
          )}
        </div>
      }
    >
      <PipelineRoad
        stages={openStages}
        onMove={requestMove}
        leads={boardDeals}
        selected={filters.stageId}
        onSelect={(v) => changeFilters((f) => ({ ...f, stageId: v ?? '' }))}
      />
      <div className='bg-card border rounded-xl p-3 grid grid-cols-2 lg:grid-cols-4 gap-2 items-end'>
        <div className='flex col-span-2 sm:col-span-1 border rounded-xl overflow-hidden'>
          {(['all', 'my'] as const).map((s) => (
            <button
              key={s}
              onClick={() => changeFilters((f) => ({ ...f, scope: s }))}
              className={`px-3 h-11 ${filters.scope === s ? 'bg-selected text-selected-foreground' : ''}`}
            >
              {s === 'all' ? 'All deals' : 'My deals'}
            </button>
          ))}
        </div>
        <Input
          aria-label='Search deals'
          className='h-11 min-w-0'
          placeholder='Search'
          value={filters.q}
          onChange={(e) => changeFilters((f) => ({ ...f, q: e.target.value }))}
        />
        <Field label='Salesperson'>
          <SearchSelect
            searchLabel='Salesperson'
            className='h-11'
            value={filters.personId}
            onValueChange={(v) => changeFilters((f) => ({ ...f, personId: v }))}
            options={[{ id: '', name: 'Everyone' }, ...pipeline.people].map(choice)}
          />
        </Field>
        <Select
          aria-label='Package'
          className='h-11'
          value={filters.packageId}
          onValueChange={(v) => changeFilters((f) => ({ ...f, packageId: v }))}
          options={[{ id: '', name: 'Any package' }, ...packages].map(choice)}
        />
        <Select
          aria-label='Due'
          className='h-11'
          value={filters.due}
          onValueChange={(v) => changeFilters((f) => ({ ...f, due: v as Filters['due'] }))}
          options={[
            { id: '', name: 'Any due' },
            { id: 'late', name: 'Late' },
            { id: 'today', name: 'Today' },
            { id: 'upcoming', name: 'Upcoming' },
            { id: 'none', name: 'No date' }
          ].map(choice)}
        />
        <Field label='Stage'>
          <Select
            options={[{ id: '', name: 'All stages' }, ...stages].map(choice)}
            value={filters.stageId}
            onValueChange={(stageId) => {
              changeFilters((f) => ({ ...f, stageId }));
              setShowClosed(stages.some((s) => s.id === stageId && s.outcome !== 'OPEN'));
            }}
          />
        </Field>
        <Field label='Close from'>
          <DatePicker
            value={filters.from}
            onValueChange={(v) => changeFilters((f) => ({ ...f, from: v }))}
            max={filters.to || undefined}
          />
        </Field>
        <Field label='Close through'>
          <DatePicker
            value={filters.to}
            onValueChange={(v) => changeFilters((f) => ({ ...f, to: v }))}
            min={filters.from || undefined}
          />
        </Field>
      </div>

      {error && (
        <div role='alert' className='text-sm text-destructive'>
          {error}
        </div>
      )}

      {!listDeals.length && (
        <div className='text-muted-foreground rounded-xl border border-dashed p-4'>
          {deals.length
            ? 'No deals match these filters.'
            : 'No deals yet. Start by adding your first prospect.'}
        </div>
      )}
      {view === 'board' ? (
        <div className='flex gap-3 overflow-x-auto pb-2 snap-x'>
          {openStages
            .filter((s) => !filters.stageId || filters.stageId === s.id)
            .map((s) => {
              const ds = boardDeals.filter((d) => d.stageId === s.id);
              return (
                <div
                  key={s.id}
                  className='shrink-0 w-64 space-y-2 snap-start min-h-32'
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const d = deals.find((x) => x.id === e.dataTransfer.getData('text/plain'));
                    if (d) requestMove(d, s);
                  }}
                >
                  <div className='text-sm font-medium text-primary px-1'>
                    {s.name} <span className='text-muted-foreground'>({ds.length})</span>
                  </div>
                  {ds.map((d) => (
                    <Card
                      key={d.id}
                      deal={d}
                      currency={d.currency}
                      timezone={timezone}
                      onOpen={() => setSheet({ deal: d })}
                      onMove={moveByOffset}
                    />
                  ))}
                </div>
              );
            })}
        </div>
      ) : (
        <div className='bg-card border rounded-xl overflow-x-auto'>
          <div className='space-y-2 p-3 md:hidden'>
            {pageDeals.map((d) => (
              <div key={d.id}>
                <Card
                  deal={d}
                  currency={d.currency}
                  timezone={timezone}
                  onOpen={() => setSheet({ deal: d })}
                  onMove={moveByOffset}
                />
                <p className='text-xs text-muted-foreground px-3'>
                  {stageName(d.stageId)} · Close {d.expectedClose || '—'}
                </p>
              </div>
            ))}
          </div>
          <table className='hidden w-full text-sm md:table'>
            <thead className='text-muted-foreground border-b'>
              <tr>
                {(
                  [
                    ['name', 'Deal'],
                    ['companyName', 'Company'],
                    ['stageId', 'Stage'],
                    ['salespersonName', 'Owner'],
                    ['proposal', 'Package'],
                    ['value', 'Value'],
                    ['dueAt', 'Due'],
                    ['expectedClose', 'Close']
                  ] as const
                ).map(([k, l]) => (
                  <th key={k} className='text-left px-3 py-2 '>
                    <button
                      className='min-h-11'
                      onClick={() => {
                        setPage(0);
                        setSort((s) => ({ k, dir: s.k === k && s.dir === 1 ? -1 : 1 }));
                      }}
                    >
                      {l}
                      {sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageDeals.map((d) => (
                <tr key={d.id} className='border-b hover:bg-primary/5 '>
                  <td className='px-3 py-2'>
                    <button className='min-h-11 text-primary' onClick={() => setSheet({ deal: d })}>
                      {d.name}
                    </button>
                  </td>
                  <td className='px-3 py-2'>{d.companyName}</td>
                  <td className='px-3 py-2'>{stageName(d.stageId)}</td>
                  <td className='px-3 py-2'>{d.salespersonName || '—'}</td>
                  <td className='px-3 py-2'>{d.proposal?.name || '—'}</td>
                  <td className='px-3 py-2'>{money(d.currency, d.value)}</td>
                  <td className='px-3 py-2'>{d.dueAt ? dueBucket(d.dueAt, timezone) : '—'}</td>
                  <td className='px-3 py-2'>{d.expectedClose || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className='flex items-center justify-between p-3 text-sm text-muted-foreground'>
            <span>{sorted.length} deals</span>
            <div className='flex gap-2 items-center'>
              <Button
                variant='ghost'
                className='h-11'
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Prev
              </Button>
              <span>
                {currentPage + 1}/{pages}
              </span>
              <Button
                variant='ghost'
                className='h-11'
                disabled={currentPage + 1 >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className='bg-card border rounded-xl'>
        <button
          className='w-full flex justify-between items-center px-4 h-11'
          onClick={() => setShowClosed((v) => !v)}
        >
          <span className='font-medium text-primary'>Closed · Won / Lost ({closed.length})</span>
          <span>{showClosed ? '▾' : '▸'}</span>
        </button>
        {showClosed && (
          <div className='border-t divide-y'>
            {closed.length === 0 && (
              <div className='p-4 text-muted-foreground text-sm'>No closed deals match.</div>
            )}
            {closed.map((d) => {
              const st = stages.find((s) => s.id === d.stageId)!;
              return (
                <div key={d.id} className='flex justify-between items-center px-4 py-2 gap-2'>
                  <button className='text-left flex-1' onClick={() => setSheet({ deal: d })}>
                    <div className='text-sm'>{d.name}</div>
                    <div className='text-xs text-muted-foreground'>
                      {st.name} · {money(d.currency, d.value)}
                      {d.lostReason ? ` · ${d.lostReason}` : ''}
                    </div>
                  </button>
                  {openStages[0] && (
                    <Button
                      variant='ghost'
                      className='h-11'
                      onClick={() => requestMove(d, openStages[0])}
                    >
                      Reopen
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {sheet && (
        <DealSheet
          eventId={eventId}
          pipeline={pipeline}
          stageDialogs={stageDialogs}
          deal={sheet.deal || undefined}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null);
            load();
          }}
          onMove={(d, sid) => {
            const st = stages.find((s) => s.id === sid);
            if (st) requestMove(d, st);
          }}
        />
      )}

      {settingsOpen && (
        <Sheet
          open
          onOpenChange={(o) => {
            if (!o) setSettingsOpen(null);
          }}
        >
          <SheetContent className='data-[side=right]:w-full data-[side=right]:sm:max-w-xl overflow-auto p-4'>
            <SheetTitle>Sales settings</SheetTitle>
            <SalesSettings
              eventId={eventId}
              pipeline={settingsOpen}
              onClose={() => setSettingsOpen(null)}
              onSaved={() => {
                setSettingsOpen(null);
                load();
              }}
            />
          </SheetContent>
        </Sheet>
      )}

      {!sheet && stageDialogs}
    </PageShell>
  );
}

function LostDialog({
  deal,
  reasons,
  reasonId,
  setReasonId,
  onCancel,
  onConfirm
}: {
  deal: Deal;
  reasons: { id: string; name: string }[];
  reasonId: string;
  setReasonId: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const stop = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.stopPropagation();
    };
    el.addEventListener('keydown', stop);
    el.showModal();
    el.querySelector<HTMLButtonElement>('[data-lost-cancel]')?.focus();
    return () => {
      el.removeEventListener('keydown', stop);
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
      aria-labelledby='lost-title'
      className='bg-card text-foreground m-auto w-[min(420px,92vw)] rounded-xl border p-5 backdrop:bg-black/50 space-y-4'
    >
      <h2 id='lost-title' className='font-semibold text-primary'>
        Mark “{deal.name}” lost
      </h2>
      <Field label='Lost reason'>
        <Select
          aria-label='Lost reason'
          portalContainer={ref}
          value={reasonId}
          onValueChange={setReasonId}
          options={[{ id: '', name: 'Select a reason' }, ...reasons].map(choice)}
        />
      </Field>
      <div className='flex justify-end gap-2'>
        <Button variant='ghost' data-lost-cancel onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!reasonId} onClick={onConfirm}>
          Confirm
        </Button>
      </div>
    </dialog>
  );
}

function Card({
  deal,
  currency,
  timezone,
  onOpen,
  onMove
}: {
  deal: Deal;
  currency: string;
  timezone: string;
  onOpen: () => void;
  onMove: (d: Deal, dir: number) => void;
}) {
  const b = dueBucket(deal.dueAt, timezone);
  return (
    <div
      draggable
      tabIndex={0}
      role='button'
      onClick={onOpen}
      onDragStart={(e) => e.dataTransfer.setData('text/plain', deal.id)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onMove(deal, 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onMove(deal, -1);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className='bg-card border rounded-xl p-3 min-h-[44px] cursor-pointer space-y-1 focus:ring-2 focus:ring-primary outline-none'
    >
      <div className='text-sm font-medium truncate'>{deal.name}</div>
      <div className='text-xs text-muted-foreground truncate'>{deal.companyName}</div>
      <div className='text-xs truncate'>
        {deal.salespersonName || 'Unassigned'}
        {deal.proposal ? ' · ' + deal.proposal.name + ' × ' + deal.proposal.units : ''}
      </div>
      <div className='flex justify-between text-xs'>
        <span>{money(currency, deal.value)}</span>
        {deal.dueAt && (
          <span
            className={
              b === 'late'
                ? 'text-destructive'
                : b === 'today'
                  ? 'text-primary'
                  : 'text-muted-foreground'
            }
          >
            {b}
          </span>
        )}
      </div>
    </div>
  );
}

export function SalesOverview({ eventId }: { eventId: string }) {
  const [p, setP] = useState<Pipeline | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const update = () =>
      sales<Pipeline>(eventId, 'pipeline')
        .then((data) => {
          setP(data);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    void update();
    const timer = setInterval(update, 60000);
    return () => clearInterval(timer);
  }, [eventId]);
  if (failed) return <p role='alert'>Unable to load the sales pipeline.</p>;
  if (!p)
    return (
      <div className='bg-card border rounded-xl p-4 text-muted-foreground'>Loading pipeline…</div>
    );
  const timezone = p.timezone;
  const open = p.stages.filter((s) => s.outcome === 'OPEN');
  const openDeals = p.deals.filter((d) => open.some((s) => s.id === d.stageId));
  const mine = p.manager ? openDeals : openDeals.filter((d) => d.salespersonId === p.memberId);
  const followups = mine
    .filter((d) => d.dueAt)
    .toSorted((a, b) => (a.dueAt || '').localeCompare(b.dueAt || ''))
    .slice(0, 6);
  return (
    <div className='grid gap-4 md:grid-cols-2'>
      <div className='bg-card border rounded-xl p-4 space-y-2'>
        <div className='flex justify-between items-center'>
          <h2 className='font-semibold text-primary'>Pipeline</h2>
          <Link href='leads' className='text-sm text-primary underline'>
            Open CRM
          </Link>
        </div>
        {open.map((s) => {
          const ds = openDeals.filter((d) => d.stageId === s.id);
          const total = stageTotals(ds);
          return (
            <Link
              key={s.id}
              href={`leads?stageId=${s.id}`}
              className='flex justify-between text-sm py-1 border-b last:border-0'
            >
              <span>{s.name}</span>
              <span className='text-muted-foreground'>
                {ds.length} · {total}
              </span>
            </Link>
          );
        })}
      </div>
      <div className='bg-card border rounded-xl p-4 space-y-2'>
        <div className='flex justify-between items-center'>
          <h2 className='font-semibold text-primary'>Follow-ups</h2>
          <Link href='leads' className='text-sm text-primary underline'>
            View all
          </Link>
        </div>
        {followups.length === 0 && <p className='text-sm text-muted-foreground'>Nothing due.</p>}
        {followups.map((d) => (
          <Link
            key={d.id}
            href={`leads?q=${encodeURIComponent(d.name)}`}
            className='flex justify-between text-sm py-1 border-b last:border-0'
          >
            <span className='truncate'>{d.name}</span>
            <span
              className={
                dueBucket(d.dueAt, timezone) === 'late' ? 'text-destructive' : 'text-primary'
              }
            >
              {dueBucket(d.dueAt, timezone)} · {eventLocal(d.dueAt!, timezone).replace('T', ' ')}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
