'use client';

import { WinPackageDialog } from '@/features/deliverables/win-package-dialog';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Select } from '@/components/ui/select';
import { Field } from '@/features/workspace/components/forms';
import { sales, type Deal, type Pipeline, type Stage } from '@/features/sales/api';
import { cn } from '@/lib/utils';
import { ClosedDeals } from './closed-deals';
import { DealCard } from './deal-card';
import { DealFilters, filtersFromQuery, matchesDeal, type Filters } from './deal-filters';
import { DealsTable, type Sort } from './deals-table';
import { PipelineRoad } from './pipeline-road';

// Fetched the first time they are opened, which keeps them out of the board's first load.
const DealSheet = dynamic(() => import('@/features/sales/deal-sheet').then((m) => m.DealSheet));
const SalesSettings = dynamic(() =>
  import('@/features/sales/settings').then((m) => m.SalesSettings)
);

type Props = { eventId: string; initialPipeline: Pipeline };

export function LeadsView(props: Props) {
  const query = useSearchParams().toString();
  return <LeadsContent key={query} {...props} query={query} />;
}

function LeadsContent({ eventId, initialPipeline, query }: Props & { query: string }) {
  const [pipeline, setPipeline] = useState(initialPipeline);
  const [loadError, setLoadError] = useState('');
  // Kept apart from the load error, which the next successful poll clears.
  const [moveError, setMoveError] = useState('');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [sheet, setSheet] = useState<{ deal: Deal | null } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<Pipeline | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ deal: Deal; stage: Stage } | null>(null);
  const [reasonId, setReasonId] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: 'name', direction: 1 });
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState(() => filtersFromQuery(query));
  const requests = useRef(0);
  const moving = useRef(false);

  const load = useCallback(() => {
    // A slow, older response must not overwrite a newer one.
    const request = ++requests.current;
    return sales<Pipeline>(eventId, 'pipeline')
      .then((next) => {
        if (request !== requests.current) return next;
        setPipeline(next);
        setLoadError('');
        return next;
      })
      .catch((error: Error) => {
        if (request === requests.current) setLoadError(error.message);
        return undefined;
      });
  }, [eventId]);
  useEffect(() => {
    // The server rendered this page, but Back can show an older copy of it.
    void load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const { stages, deals, timezone } = pipeline;
  const openStages = stages.filter((stage) => stage.outcome === 'OPEN');
  const stageName = (id: string) => stages.find((stage) => stage.id === id)?.name || '';
  const boardDeals = deals.filter((deal) => matchesDeal(deal, filters, pipeline));
  const listDeals = boardDeals.filter(
    (deal) => !filters.stageId || deal.stageId === filters.stageId
  );
  const closed = listDeals.filter((deal) => !openStages.some((s) => s.id === deal.stageId));

  function changeFilters(change: Partial<Filters>) {
    setPage(0);
    setFilters((current) => ({ ...current, ...change }));
  }

  async function commitMove(deal: Deal, stageId: string, reason?: string) {
    // A second move would carry the same revision and be rejected.
    if (moving.current) return;
    moving.current = true;
    setMoveTarget(null);
    setMoveError('');
    try {
      await sales(eventId, 'move', {
        id: deal.id,
        revision: deal.revision,
        stageId,
        reasonId: reason
      });
      setSheet(null);
      await load();
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : 'Unable to move deal.');
      const latest = await load();
      // An open sheet holds a copy of the deal, which a failed move usually means is out of date.
      setSheet((current) => {
        const fresh = latest?.deals.find((d) => d.id === current?.deal?.id);
        return fresh ? { deal: fresh } : current;
      });
    } finally {
      moving.current = false;
    }
  }
  async function requestMove(deal: Deal, stage: Stage) {
    if (stage.id === deal.stageId) return;
    if (stage.outcome === 'OPEN') return commitMove(deal, stage.id);
    setReasonId('');
    setMoveTarget({ deal, stage });
  }
  async function moveByOffset(deal: Deal, offset: number) {
    const index = openStages.findIndex((stage) => stage.id === deal.stageId);
    // A closed deal is reopened with its button, never by a stray arrow key.
    const target = index < 0 ? undefined : openStages[index + offset];
    if (!target) return;
    await requestMove(deal, target);
    // The card is redrawn in its new column, so give it focus again.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-deal="${deal.id}"]`)?.focus()
    );
  }
  const openSheet = (deal: Deal | null) => {
    setMoveError('');
    setSheet({ deal });
  };

  // Losing a deal cancels its confirmed agreement, which only owners and admins may do.
  const proposal = moveTarget?.stage.outcome === 'LOST' ? moveTarget.deal.proposal : null;
  const releases = proposal?.assignmentId && !proposal.assignmentCancelled ? proposal : null;
  const blocked = !!releases && !pipeline.manager;
  const stageDialogs =
    moveTarget?.stage.outcome === 'WON' && moveTarget.deal.proposal ? (
      <WinPackageDialog
        eventId={eventId}
        manager={pipeline.manager}
        deal={moveTarget.deal}
        onConfirm={() => void commitMove(moveTarget.deal, moveTarget.stage.id)}
        onCancel={() => setMoveTarget(null)}
      />
    ) : (
      moveTarget && (
        <ConfirmDialog
          title={
            `Mark “${moveTarget.deal.name}” ` +
            (moveTarget.stage.outcome === 'LOST' ? 'lost' : 'won?')
          }
          description={
            blocked
              ? 'An owner or admin must mark this deal lost, because it releases a confirmed package.'
              : releases
                ? `Releases the confirmed ${releases.name} × ${releases.units} and freezes its delivery progress.`
                : `Moves to ${moveTarget.stage.name}.`
          }
          confirmLabel={moveTarget.stage.outcome === 'LOST' ? 'Mark lost' : 'Mark won'}
          confirmDisabled={blocked || (moveTarget.stage.outcome === 'LOST' && !reasonId)}
          onConfirm={() =>
            void commitMove(moveTarget.deal, moveTarget.stage.id, reasonId || undefined)
          }
          onCancel={() => setMoveTarget(null)}
        >
          {moveTarget.stage.outcome === 'LOST'
            ? (dialog) => (
                <Field label='Lost reason'>
                  <Select
                    aria-label='Lost reason'
                    portalContainer={dialog}
                    value={reasonId}
                    onValueChange={setReasonId}
                    options={[
                      { value: '', label: 'Select a reason' },
                      ...pipeline.reasons.map(({ id, name }) => ({ value: id, label: name }))
                    ]}
                  />
                </Field>
              )
            : undefined}
        </ConfirmDialog>
      )
    );

  const error = moveError || loadError;

  return (
    <PageShell
      title='Sales CRM'
      className='min-w-0 max-w-full'
      actions={
        <div className='flex flex-wrap gap-2'>
          <div className='flex border rounded-xl overflow-hidden'>
            {(['board', 'list'] as const).map((option) => (
              <button
                key={option}
                type='button'
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className={cn(
                  'px-4 h-11 capitalize',
                  view === option ? 'bg-selected text-selected-foreground' : 'bg-card'
                )}
              >
                {option}
              </button>
            ))}
          </div>
          <Button className='h-11' onClick={() => openSheet(null)}>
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
        onMove={(deal, stage) => void requestMove(deal, stage)}
        leads={boardDeals}
        selected={filters.stageId}
        onSelect={(stageId) => changeFilters({ stageId: stageId ?? '' })}
      />
      <DealFilters
        filters={filters}
        pipeline={pipeline}
        onChange={changeFilters}
        onStageChange={(stageId) => {
          changeFilters({ stageId });
          setShowClosed(!!stageId && !openStages.some((stage) => stage.id === stageId));
        }}
      />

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
            .filter((stage) => !filters.stageId || filters.stageId === stage.id)
            .map((stage) => {
              const inStage = boardDeals.filter((deal) => deal.stageId === stage.id);
              return (
                <div
                  key={stage.id}
                  className='shrink-0 w-64 space-y-2 snap-start min-h-32'
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData('text/plain');
                    const dropped = deals.find((deal) => deal.id === id);
                    if (dropped) void requestMove(dropped, stage);
                  }}
                >
                  <div className='text-sm font-medium text-primary px-1'>
                    {stage.name} <span className='text-muted-foreground'>({inStage.length})</span>
                  </div>
                  {inStage.map((deal) => (
                    <DealCard
                      key={deal.id}
                      deal={deal}
                      timezone={timezone}
                      onOpen={() => openSheet(deal)}
                      onMove={moveByOffset}
                    />
                  ))}
                </div>
              );
            })}
        </div>
      ) : (
        <DealsTable
          deals={listDeals}
          stageName={stageName}
          timezone={timezone}
          sort={sort}
          onSort={(next) => {
            setPage(0);
            setSort(next);
          }}
          page={page}
          onPage={setPage}
          onOpen={openSheet}
          onMove={moveByOffset}
        />
      )}

      <ClosedDeals
        deals={closed}
        open={showClosed}
        onToggle={() => setShowClosed((value) => !value)}
        stageName={stageName}
        reopenTo={openStages[0]}
        onOpen={openSheet}
        onReopen={(deal, stage) => void requestMove(deal, stage)}
      />

      {sheet && (
        <DealSheet
          // A new revision means the deal was reloaded, so the form starts again from it.
          key={sheet.deal ? sheet.deal.id + ':' + sheet.deal.revision : 'new'}
          eventId={eventId}
          pipeline={pipeline}
          stageDialogs={stageDialogs}
          deal={sheet.deal || undefined}
          moveError={moveError}
          onClose={() => setSheet(null)}
          onStale={() => void load()}
          onSaved={() => {
            setSheet(null);
            void load();
          }}
          onMove={(deal, stageId) => {
            const stage = stages.find((s) => s.id === stageId);
            if (stage) void requestMove(deal, stage);
          }}
        />
      )}

      {settingsOpen && (
        <SalesSettings
          eventId={eventId}
          pipeline={settingsOpen}
          onClose={() => setSettingsOpen(null)}
          onSaved={() => {
            setSettingsOpen(null);
            void load();
          }}
        />
      )}

      {!sheet && stageDialogs}
    </PageShell>
  );
}
