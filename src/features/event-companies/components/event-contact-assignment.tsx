'use client';

import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePagedList } from '@/features/companies/components/use-paged-list';
import { listContacts } from '@/features/company-directory/api';
import { ApiError } from '@/lib/api-client';
import { assignEventContacts } from '../api';

export interface EventContactAssignmentProps {
  eventId: string;
  companyId: string;
  revision: number;
  assignedContactIds: string[];
  onSaved: () => void;
}

export function EventContactAssignment(props: EventContactAssignmentProps) {
  const { revision, onSaved } = props;
  const [panelOpen, setPanelOpen] = React.useState(false);
  // The revision the last save produced. Until the parent catches up, its data is out of date.
  const [savedRevision, setSavedRevision] = React.useState<number | null>(null);
  const locked = savedRevision !== null && revision < savedRevision;

  return (
    <div className='space-y-3'>
      {panelOpen ? (
        <AssignmentForm
          {...props}
          onStored={(stored) => {
            setSavedRevision(stored);
            setPanelOpen(false);
            onSaved();
          }}
          onCancel={() => setPanelOpen(false)}
        />
      ) : (
        // Locked means the parent's refresh failed, so offer it again before editing.
        <Button
          type='button'
          variant='outline'
          onClick={locked ? onSaved : () => setPanelOpen(true)}
        >
          {locked ? 'Retry refresh' : 'Assign contacts'}
        </Button>
      )}
    </div>
  );
}

/** Mounted only while open, so each opening starts from the latest assignments. */
function AssignmentForm({
  eventId,
  companyId,
  revision,
  assignedContactIds,
  onSaved,
  onStored,
  onCancel
}: EventContactAssignmentProps & {
  onStored: (revision: number) => void;
  onCancel: () => void;
}) {
  const fetchPage = React.useCallback(
    (after?: string) => listContacts(companyId, after),
    [companyId]
  );
  const contacts = usePagedList(fetchPage);
  const loaded = contacts.items ?? [];
  const loading = contacts.loadingMore || (contacts.items === null && !contacts.error);

  const [search, setSearch] = React.useState('');
  const [selectedIds, setSelectedIds] = React.useState(() => new Set(assignedContactIds));
  // The revision the selection was made against, so a later change cannot be overwritten.
  const [openRevision] = React.useState(revision);
  const stale = revision !== openRevision;
  const [submitPending, setSubmitPending] = React.useState(false);
  const [submitError, setSubmitError] = React.useState('');
  const searchId = React.useId();

  const query = search.trim().toLowerCase();
  const filtered = query
    ? loaded.filter((c) =>
        [c.name, c.email, c.title].some((value) => value?.toLowerCase().includes(query))
      )
    : loaded;

  function handleToggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitPending(true);
    setSubmitError('');
    try {
      const saved = await assignEventContacts(eventId, {
        companyId,
        revision: openRevision,
        contactIds: Array.from(selectedIds)
      });
      onStored(saved.revision);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save. Please try again.');
      // Someone else saved first. Refresh now, so reopening the panel shows their change.
      if (err instanceof ApiError && err.status === 409) onSaved();
    } finally {
      setSubmitPending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label='Assign contacts to company'
      className='border-input bg-background space-y-4 rounded-lg border p-4'
    >
      <div className='space-y-1'>
        <label htmlFor={searchId} className='text-foreground text-sm font-medium'>
          Search contacts
        </label>
        <Input
          id={searchId}
          type='search'
          placeholder='Name, email or title…'
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoComplete='off'
        />
      </div>

      <fieldset className='m-0 space-y-2 border-0 p-0'>
        <legend className='text-foreground mb-2 text-sm font-medium'>
          Select contacts to assign
        </legend>

        {contacts.error && (
          <p role='alert' className='text-destructive text-sm'>
            {contacts.error}{' '}
            <Button type='button' variant='ghost' onClick={() => void contacts.reload()}>
              Reload contacts
            </Button>
          </p>
        )}

        {!contacts.error && loaded.length === 0 && !loading && (
          <p className='text-muted-foreground text-sm'>No contacts found for this company.</p>
        )}

        {filtered.length === 0 && loaded.length > 0 && (
          <p className='text-muted-foreground text-sm'>No contacts match your search.</p>
        )}

        {query && contacts.nextCursor && (
          <p className='text-muted-foreground text-sm'>
            Only the contacts loaded so far are searched. Load more to search the rest.
          </p>
        )}

        <ul className='max-h-56 space-y-1 overflow-y-auto pr-1'>
          {filtered.map((contact) => {
            const checkId = `contact-check-${contact.id}`;
            return (
              <li key={contact.id}>
                <label
                  htmlFor={checkId}
                  className='hover:bg-muted flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 transition-colors pointer-coarse:min-h-11'
                >
                  <input
                    id={checkId}
                    type='checkbox'
                    checked={selectedIds.has(contact.id)}
                    onChange={() => handleToggle(contact.id)}
                    className='accent-primary mt-0.5 size-4 shrink-0'
                  />
                  <span className='flex flex-col text-sm leading-snug'>
                    <span className='text-foreground font-medium'>{contact.name}</span>
                    {(contact.title || contact.email) && (
                      <span className='text-muted-foreground'>
                        {[contact.title, contact.email].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>

        {contacts.nextCursor && !loading && (
          <Button
            type='button'
            variant='ghost'
            onClick={() => void contacts.loadMore()}
            className='mt-1'
          >
            Load more
          </Button>
        )}

        {loading && (
          <p className='text-muted-foreground text-sm' aria-live='polite'>
            Loading…
          </p>
        )}
      </fieldset>

      {submitError && (
        <p role='alert' aria-live='assertive' className='text-destructive text-sm'>
          {submitError}
        </p>
      )}

      {stale && !submitError && (
        <p role='status' className='text-muted-foreground text-sm'>
          This panel is out of date. Cancel and reopen to edit the latest data.
        </p>
      )}

      <div className='flex items-center gap-2 pt-1'>
        <Button type='submit' disabled={submitPending || stale}>
          {submitPending ? 'Saving…' : 'Save'}
        </Button>
        <Button type='button' variant='outline' onClick={onCancel} disabled={submitPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
