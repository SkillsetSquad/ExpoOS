'use client';

import { useState } from 'react';
import { IconArrowUp, IconArrowDown, IconLock, IconPlus, IconX } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { LoadingButton } from '@/components/ui/loading-button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { panelClass } from '@/features/workspace/components/form-styles';
import { useUnloadWarning } from '@/hooks/use-unload-warning';
import { sales, type Pipeline } from './api';

type StageDraft = { key: number; id?: string; name: string };
type ReasonDraft = { key: number; id?: string; name: string };

let sequence = 0;
const nextKey = () => ++sequence;

export function SalesSettings({
  eventId,
  pipeline,
  onClose,
  onSaved
}: {
  eventId: string;
  pipeline: Pipeline;
  onClose: () => void;
  onSaved: () => void;
}) {
  const openStages = pipeline.stages.filter((s) => s.outcome === 'OPEN');
  const lockedStages = pipeline.stages.filter((s) => s.outcome !== 'OPEN');
  const occupiedIds = new Set(pipeline.deals.map((d) => d.stageId));

  const [stages, setStages] = useState<StageDraft[]>(() =>
    openStages.map((s) => ({ key: nextKey(), id: s.id, name: s.name }))
  );
  const [reasons, setReasons] = useState<ReasonDraft[]>(() =>
    pipeline.reasons.map((r) => ({ key: nextKey(), id: r.id, name: r.name }))
  );
  const [transfers, setTransfers] = useState<Record<string, string>>({});
  const [pendingRemove, setPendingRemove] = useState<StageDraft | null>(null);
  const [transferStage, setTransferStage] = useState<{ draft: StageDraft; dest: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [discarding, setDiscarding] = useState(false);
  const snapshot = JSON.stringify([stages, reasons]);
  const [initial] = useState(snapshot);
  const dirty = snapshot !== initial || Object.keys(transfers).length > 0;
  useUnloadWarning(dirty);

  // Escape or a tap outside must not throw away the edits.
  function requestClose() {
    if (busy) return;
    if (dirty) setDiscarding(true);
    else onClose();
  }

  function move(index: number, step: number) {
    setStages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(index + step, 0, item);
      return next;
    });
  }

  function requestRemove(draft: StageDraft) {
    if (!draft.id) {
      setStages((prev) => prev.filter((s) => s.key !== draft.key));
    } else if (Object.values(transfers).includes(draft.id)) {
      setError('Save pending transfers before removing their destination.');
    } else if (occupiedIds.has(draft.id)) {
      const others = stages.filter((s) => s.key !== draft.key && s.id);
      setTransferStage({ draft, dest: others[0]?.id ?? '' });
    } else {
      setPendingRemove(draft);
    }
  }

  function doRemove(draft: StageDraft, dest?: string) {
    setStages((prev) => prev.filter((s) => s.key !== draft.key));
    if (draft.id && dest) {
      setTransfers((prev) => ({ ...prev, [draft.id!]: dest }));
    }
    setPendingRemove(null);
    setTransferStage(null);
  }

  async function save() {
    setError('');
    if (!stages.length || !reasons.length) {
      setError('Keep at least one open stage and one lost reason.');
      return;
    }
    if (stages.some((s) => !s.name.trim())) {
      setError('Each stage must have a name.');
      return;
    }
    if (reasons.some((r) => !r.name.trim())) {
      setError('Each lost reason must have a name.');
      return;
    }
    const removedIds = openStages.map((s) => s.id).filter((id) => !stages.some((s) => s.id === id));
    for (const id of removedIds) {
      if (occupiedIds.has(id) && !transfers[id]) {
        setError('Choose a destination for all stages with active deals.');
        return;
      }
    }
    setBusy(true);
    try {
      await sales(eventId, 'configure', {
        version: pipeline.version,
        stages: stages.map((s) => ({ ...(s.id ? { id: s.id } : {}), name: s.name.trim() })),
        reasons: reasons.map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name.trim() })),
        transfers
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  }

  const transferOptions = transferStage
    ? stages
        .filter((s) => s.key !== transferStage.draft.key && s.id)
        .map((s) => ({ value: s.id!, label: s.name || '(unnamed)' }))
    : [];

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <SheetContent className='data-[side=right]:w-full data-[side=right]:sm:max-w-xl overflow-auto p-4'>
        <SheetTitle>Sales settings</SheetTitle>
        <div className='space-y-6'>
          <section className={panelClass}>
            <h2 className='text-base font-semibold'>Pipeline stages</h2>
            <div className='space-y-2'>
              {stages.map((stage, i) => (
                <div key={stage.key}>
                  <div className='flex items-center gap-2'>
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon'
                      disabled={i === 0 || busy}
                      aria-label={'Move ' + (stage.name || 'stage') + ' up'}
                      onClick={() => move(i, -1)}
                    >
                      <IconArrowUp size={16} />
                    </Button>
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon'
                      disabled={i === stages.length - 1 || busy}
                      aria-label={'Move ' + (stage.name || 'stage') + ' down'}
                      onClick={() => move(i, 1)}
                    >
                      <IconArrowDown size={16} />
                    </Button>
                    <Input
                      className='flex-1'
                      value={stage.name}
                      maxLength={60}
                      placeholder='Stage name'
                      disabled={busy}
                      aria-label='Stage name'
                      onChange={(e) =>
                        setStages((prev) =>
                          prev.map((s) =>
                            s.key === stage.key ? { ...s, name: e.target.value } : s
                          )
                        )
                      }
                    />
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon'
                      disabled={busy}
                      aria-label={'Remove ' + (stage.name || 'stage')}
                      onClick={() => requestRemove(stage)}
                    >
                      <IconX size={16} />
                    </Button>
                  </div>
                  {transferStage?.draft.key === stage.key && (
                    <div className='bg-muted/30 mt-2 space-y-3 rounded-lg border p-3'>
                      <p className='text-sm'>
                        Move deals from <strong>{stage.name}</strong> to:
                      </p>
                      {transferOptions.length === 0 ? (
                        <p className='text-destructive text-sm'>
                          No other open stages available. Add another stage first.
                        </p>
                      ) : (
                        <>
                          <Select
                            aria-label='Transfer destination'
                            value={transferStage.dest}
                            options={transferOptions}
                            onValueChange={(v) =>
                              setTransferStage((prev) => (prev ? { ...prev, dest: v } : null))
                            }
                          />
                          <div className='flex gap-2'>
                            <Button
                              type='button'
                              variant='destructive'
                              disabled={!transferStage.dest}
                              onClick={() => doRemove(transferStage.draft, transferStage.dest)}
                            >
                              Remove stage
                            </Button>
                            <Button
                              type='button'
                              variant='ghost'
                              onClick={() => setTransferStage(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {lockedStages.map((stage) => (
                <div key={stage.id} className='flex items-center gap-2 opacity-60'>
                  <span className='pointer-coarse:size-11 size-9 shrink-0' />
                  <span className='pointer-coarse:size-11 size-9 shrink-0' />
                  <div className='pointer-coarse:h-11 flex h-9 flex-1 items-center gap-2 rounded-lg border px-2.5 text-sm text-muted-foreground'>
                    <IconLock size={14} aria-hidden />
                    {stage.name}
                    <span className='ml-auto text-xs uppercase tracking-wide'>
                      {stage.outcome === 'WON' ? 'Won' : 'Lost'}
                    </span>
                  </div>
                  <span className='pointer-coarse:size-11 size-9 shrink-0' />
                </div>
              ))}
            </div>
            <Button
              type='button'
              variant='outline'
              disabled={busy}
              onClick={() => setStages((prev) => [...prev, { key: nextKey(), name: '' }])}
            >
              <IconPlus size={16} />
              Add stage
            </Button>
          </section>

          <section className={panelClass}>
            <h2 className='text-base font-semibold'>Lost reasons</h2>
            {reasons.length === 0 && (
              <p className='text-muted-foreground text-sm'>No lost reasons defined.</p>
            )}
            <div className='space-y-2'>
              {reasons.map((reason) => (
                <div key={reason.key} className='flex items-center gap-2'>
                  <Input
                    className='flex-1'
                    value={reason.name}
                    maxLength={120}
                    placeholder='Reason name'
                    disabled={busy}
                    aria-label='Lost reason'
                    onChange={(e) =>
                      setReasons((prev) =>
                        prev.map((r) => (r.key === reason.key ? { ...r, name: e.target.value } : r))
                      )
                    }
                  />
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    disabled={busy}
                    aria-label={'Remove ' + (reason.name || 'reason')}
                    onClick={() => setReasons((prev) => prev.filter((r) => r.key !== reason.key))}
                  >
                    <IconX size={16} />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              type='button'
              variant='outline'
              disabled={busy}
              onClick={() => setReasons((prev) => [...prev, { key: nextKey(), name: '' }])}
            >
              <IconPlus size={16} />
              Add reason
            </Button>
          </section>

          {error && (
            <p role='alert' className='text-destructive text-sm'>
              {error}
            </p>
          )}

          <div className='flex gap-2'>
            <LoadingButton loading={busy} onClick={() => void save()}>
              Save settings
            </LoadingButton>
            <Button type='button' variant='outline' disabled={busy} onClick={onClose}>
              Cancel
            </Button>
          </div>

          {pendingRemove && (
            <ConfirmDialog
              title={'Remove "' + pendingRemove.name + '"?'}
              description='This stage will be permanently removed from the pipeline.'
              confirmLabel='Remove'
              onCancel={() => setPendingRemove(null)}
              onConfirm={() => doRemove(pendingRemove)}
            />
          )}
          {discarding && (
            <ConfirmDialog
              title='Discard unsaved changes?'
              description='The stages and reasons you edited have not been saved.'
              confirmLabel='Discard changes'
              onConfirm={onClose}
              onCancel={() => setDiscarding(false)}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
