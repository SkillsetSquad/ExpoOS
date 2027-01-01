'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Select } from '@/components/ui/select';
import { SuggestInput } from '@/components/ui/suggest-input';
import { Field } from '@/features/workspace/components/forms';
import { apiClient, ApiError } from '@/lib/api-client';
import { hasCompletedCount, reconcileProgress } from './board-state';
import { EvidenceFiles } from './evidence-files';
import {
  APPROVAL_LABELS,
  DEPARTMENTS,
  inactiveOwnerLabel,
  STATUS_OPTIONS,
  statusLabel
} from './labels';
import type { listDeliveries } from './service';

export type Data = Awaited<ReturnType<typeof listDeliveries>>;
export type Item = Data['items'][number];

function badge(item: Item) {
  const muted = 'text-muted-foreground';
  if (item.frozen) return { label: 'Frozen', tone: muted };
  if (item.needsSetup) return { label: 'Needs setup', tone: 'text-destructive' };
  if (item.approval === 'CHANGES_REQUESTED')
    return { label: APPROVAL_LABELS[item.approval], tone: 'text-destructive' };
  if (item.approval !== 'NOT_SUBMITTED')
    return { label: APPROVAL_LABELS[item.approval], tone: 'text-primary' };
  if (item.overdue) return { label: 'Overdue', tone: 'text-destructive' };
  return { label: statusLabel(item.status), tone: muted };
}

const savedProgress = (item: Item) => ({
  completed: String(item.completed),
  status: item.status
});
const savedSetup = (item: Item) => ({
  department: item.department ?? '',
  ownerId: item.ownerId ?? '',
  deadline: item.deadline ?? ''
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details>
      <summary className='flex min-h-11 cursor-pointer items-center text-sm font-medium'>
        {title}
      </summary>
      <div className='mt-2 space-y-3'>{children}</div>
    </details>
  );
}

function ProgressBar({ value, max }: { value: number; max: number }) {
  const percent = max ? Math.round((value / max) * 100) : 0;
  return (
    <div className='bg-muted h-1.5 w-full overflow-hidden rounded-full'>
      <div className='bg-primary h-full transition-all' style={{ width: percent + '%' }} />
    </div>
  );
}

export function DeliveryRow({
  item,
  eventId,
  data,
  open,
  onToggle,
  onRefresh
}: {
  item: Item;
  eventId: string;
  data: Data;
  open: boolean;
  onToggle: () => void;
  onRefresh: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(() => savedSetup(item));
  const [progress, setProgress] = useState(() => savedProgress(item));
  const [base, setBase] = useState(() => savedProgress(item));
  const [conflict, setConflict] = useState(false);
  const [note, setNote] = useState('');

  const takeSaved = () => {
    setProgress(savedProgress(item));
    setBase(savedProgress(item));
    setConflict(false);
  };

  // A newer revision replaces the drafts, except progress the user has changed.
  const [revision, setRevision] = useState(item.revision);
  if (revision !== item.revision) {
    setRevision(item.revision);
    setSetup(savedSetup(item));
    setNote('');
    const change = reconcileProgress(base, progress, savedProgress(item));
    if (change.conflict) setConflict(true);
    else if (change.changed) takeSaved();
  }

  const status = badge(item);
  const approval = APPROVAL_LABELS[item.approval];
  const locked = item.frozen || item.approval === 'IN_REVIEW' || item.approval === 'APPROVED';
  const canWork = item.canEdit && !locked && !item.needsSetup;
  const reference = { id: item.id, revision: item.revision };

  async function send(body: { action: string } & Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await apiClient('/events/' + eventId + '/deliverables', {
        method: 'POST',
        body: JSON.stringify({ ...reference, ...body })
      });
      if (body.action === 'progress') {
        setBase(progress);
        setConflict(false);
      }
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      // Someone else saved first, so show what is there now beside the message.
      if (e instanceof ApiError && e.status === 409) await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className='bg-card mb-2 overflow-hidden rounded-lg border'>
      <button
        type='button'
        className='flex min-h-11 w-full flex-wrap items-center gap-2 px-4 py-3 text-left [overflow-wrap:anywhere]'
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className='min-w-32 flex-1 font-medium break-words'>{item.label}</span>
        <span className='text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs'>
          <span className='font-mono opacity-70'>{item.reference}</span>
          <span>· {item.packageName}</span>
          {item.dealName && (
            <span>
              · <em>{item.dealName}</em>
            </span>
          )}
          <span>· {item.companyName}</span>
        </span>
        <span className='ml-auto flex flex-wrap items-center gap-1.5'>
          <span className={`bg-muted rounded-full px-2 py-0.5 text-xs font-medium ${status.tone}`}>
            {status.label}
          </span>
          {approval !== status.label && (
            <span className='bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium'>
              {approval}
            </span>
          )}
          <span aria-hidden className='text-muted-foreground text-xs'>
            {open ? '▲' : '▼'}
          </span>
        </span>
      </button>

      {!open && (
        <div className='px-4 pb-3'>
          <ProgressBar value={item.completed} max={item.quantity} />
          <p className='text-muted-foreground mt-1 text-xs'>
            {item.completed}/{item.quantity} {item.unit} · {statusLabel(item.status)} ·{' '}
            {item.deadline ?? 'No deadline'} · {item.ownerName ?? 'Unassigned'}
          </p>
        </div>
      )}
      {open && (
        <div className='space-y-4 border-t px-4 pt-3 pb-4 [overflow-wrap:anywhere]'>
          <dl className='grid grid-cols-2 gap-x-6 gap-y-1 text-sm'>
            {[
              ['Sponsor', item.companyName],
              ['Package', item.packageName],
              ['Owner', item.ownerName ?? '—'],
              ['Deadline', item.deadline ?? '—'],
              ['Progress', `${item.completed}/${item.quantity} ${item.unit}`],
              ['Status', statusLabel(item.status)],
              ['Approval', approval]
            ].map(([term, value]) => (
              <div key={term} className='contents'>
                <dt className='text-muted-foreground'>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <ProgressBar value={item.completed} max={item.quantity} />

          {error && (
            <p role='alert' className='text-destructive text-sm'>
              {error}
            </p>
          )}

          {data.manager && !item.frozen && (
            <Section title='Setup assignment'>
              <Field label='Department'>
                <SuggestInput
                  suggestions={DEPARTMENTS}
                  value={setup.department}
                  onValueChange={(department) => setSetup((s) => ({ ...s, department }))}
                />
              </Field>
              <Field label='Owner'>
                <SearchSelect
                  searchLabel='Search members'
                  placeholder='Choose an owner'
                  options={data.members.map((m) => ({ value: m.id, label: m.name }))}
                  value={setup.ownerId}
                  selectedLabel={inactiveOwnerLabel(data.members, setup.ownerId)}
                  onValueChange={(ownerId) => setSetup((s) => ({ ...s, ownerId }))}
                />
              </Field>
              <Field label='Deadline'>
                <DatePicker
                  value={setup.deadline}
                  onValueChange={(deadline) => setSetup((s) => ({ ...s, deadline }))}
                />
              </Field>
              <Button disabled={busy} onClick={() => send({ action: 'assign', ...setup })}>
                Save setup
              </Button>
            </Section>
          )}

          {canWork && (
            <Section title='Update progress'>
              <Field label='Completed'>
                <Input
                  type='number'
                  min={0}
                  max={item.quantity}
                  value={progress.completed}
                  onChange={(e) => {
                    const completed = e.target.value;
                    const count = Number(completed);
                    setProgress({
                      completed,
                      status: !completed
                        ? progress.status
                        : count === item.quantity
                          ? 'COMPLETED'
                          : count
                            ? 'IN_PROGRESS'
                            : 'PENDING'
                    });
                  }}
                />
              </Field>
              <Field label='Status'>
                <Select
                  options={STATUS_OPTIONS}
                  value={progress.status}
                  onValueChange={(next) =>
                    setProgress((p) => ({
                      completed:
                        next === 'COMPLETED'
                          ? String(item.quantity)
                          : next === 'PENDING' || Number(p.completed) === item.quantity
                            ? '0'
                            : p.completed,
                      status: next as Item['status']
                    }))
                  }
                />
              </Field>
              {conflict && (
                <div>
                  <p role='alert' className='text-destructive text-sm'>
                    Saved progress changed while you were editing. Review the current progress
                    before saving.
                  </p>
                  <Button variant='outline' onClick={takeSaved}>
                    Use saved progress
                  </Button>
                </div>
              )}
              <Button
                disabled={busy || conflict || !hasCompletedCount(progress.completed)}
                onClick={() =>
                  send({
                    action: 'progress',
                    completed: Number(progress.completed),
                    status: progress.status
                  })
                }
              >
                Save progress
              </Button>
            </Section>
          )}

          {canWork && item.status === 'COMPLETED' && item.completed === item.quantity && (
            <Button disabled={busy} onClick={() => send({ action: 'submit' })}>
              Submit for review
            </Button>
          )}

          {data.manager && item.approval === 'IN_REVIEW' && !item.frozen && (
            <Section title='Review submission'>
              <Field label='Note (optional for approval, required for rejection)'>
                <Input value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className='flex gap-2'>
                <Button
                  disabled={busy}
                  onClick={() => send({ action: 'approve', note: note || undefined })}
                >
                  Approve
                </Button>
                <Button
                  variant='outline'
                  disabled={busy || !note.trim()}
                  onClick={() => send({ action: 'reject', note })}
                >
                  Reject
                </Button>
              </div>
            </Section>
          )}

          {item.canEdit && (
            <Section title={`Evidence files (${item.attachments.length})`}>
              <EvidenceFiles
                eventId={eventId}
                item={item}
                canUpload={canWork}
                busy={busy}
                setBusy={setBusy}
                onRefresh={onRefresh}
              />
            </Section>
          )}

          {item.history.length > 0 && (
            <Section title='History'>
              <ol className='space-y-1'>
                {item.history.map((entry, i) => (
                  <li key={i} className='text-muted-foreground flex gap-2 text-xs'>
                    <span className='shrink-0'>{new Date(entry.at).toLocaleDateString()}</span>
                    <span className='shrink-0 font-medium'>{entry.actor}</span>
                    <span>{entry.message}</span>
                  </li>
                ))}
              </ol>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}
