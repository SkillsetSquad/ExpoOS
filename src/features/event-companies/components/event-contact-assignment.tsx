'use client';

import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient, apiRequest } from '@/lib/api-client';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ContactItem {
  id: string;
  name: string;
  email?: string;
  title?: string;
}

interface ContactsPage {
  items: ContactItem[];
  nextCursor?: string | null;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface EventContactAssignmentProps {
  eventId: string;
  companyId: string;
  revision: number;
  assignedContactIds: string[];
  onSaved: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function EventContactAssignment({
  eventId,
  companyId,
  revision,
  assignedContactIds,
  onSaved
}: EventContactAssignmentProps) {
  // Panel open/close
  const [panelOpen, setPanelOpen] = React.useState(false);

  // Contact list state
  const [contacts, setContacts] = React.useState<ContactItem[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [listLoading, setListLoading] = React.useState(false);
  const [listError, setListError] = React.useState<string | null>(null);

  // Search filter (client-side)
  const [search, setSearch] = React.useState('');

  // Selected IDs — initialise from prop; persisted across Load more
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(
    () => new Set(assignedContactIds)
  );

  // Submit state
  const [submitPending, setSubmitPending] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  // #2 — snapshot of revision and IDs captured at open time, so a stale prop
  // cannot silently corrupt a concurrent save.
  const [openRevision, setOpenRevision] = React.useState(revision);

  // #2 — after a successful save, record the minimum revision the parent must
  // reach before the editor can be reopened. Derived from the POST response so
  // it is exact, not dependent on a referential-equality check of a prop array
  // that the parent recreates on every render.
  const [minSavedRevision, setMinSavedRevision] = React.useState<number | null>(null);
  // locked = parent hasn't yet refreshed its revision past our last save.
  const locked = minSavedRevision !== null && revision < minSavedRevision;
  // panelStale = the revision prop advanced while the panel was already open,
  // i.e. a concurrent writer saved; disable Save and prompt the user to reopen.
  const panelStale = panelOpen && revision !== openRevision;

  // -------------------------------------------------------------------------
  // Fetch a page of contacts
  // -------------------------------------------------------------------------

  const fetchPage = React.useCallback(
    async (cursor?: string | null) => {
      setListLoading(true);
      setListError(null);
      try {
        const params = new URLSearchParams({ companyId });
        if (cursor) params.set('after', cursor);
        const page = await apiClient<ContactsPage>(`/companies/contacts?${params.toString()}`);
        setContacts((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor ?? null);
      } catch (err) {
        setListError(err instanceof Error ? err.message : 'Failed to load contacts.');
      } finally {
        setListLoading(false);
      }
    },
    [companyId]
  );

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------

  function handleOpen() {
    // #2 — snapshot revision and IDs at the moment the editor opens so the
    // submit always sends the values that were current when the user started.
    setOpenRevision(revision);
    setSelectedIds(new Set(assignedContactIds));
    setContacts([]);
    setNextCursor(null);
    setSubmitError(null);
    setSearch('');
    setPanelOpen(true);
    void fetchPage(null);
  }

  function handleCancel() {
    setPanelOpen(false);
  }

  function handleToggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitPending(true);
    setSubmitError(null);
    try {
      const res = await apiRequest(`/events/${eventId}/companies/assign-contacts`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          // #2 — use the snapshot revision, not the live prop which may have
          // advanced while the panel was open.
          revision: openRevision,
          contactIds: Array.from(selectedIds)
        })
      });
      // #2 — 409 means a concurrent writer already advanced the revision.
      // Ask the parent to refresh now so the user can close and reopen with the
      // latest data, then surface the error without closing or mutating selection.
      if (res.status === 409) {
        const text = await res.text().catch(() => '');
        setSubmitError(
          text ||
            'This record was updated concurrently. Close the panel and reopen to get the latest data.'
        );
        onSaved();
        return;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Server error ${res.status}`);
      }
      // #2 — read the new revision from the POST response so we can derive
      // exactly when the parent has caught up, without relying on referential
      // equality of an array prop that the parent recreates on every render.
      const data = (await res.json()) as { revision: number };
      setMinSavedRevision(data.revision);
      setPanelOpen(false);
      onSaved();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save. Please try again.');
    } finally {
      setSubmitPending(false);
    }
  }

  // -------------------------------------------------------------------------
  // Filtered contacts for display
  // -------------------------------------------------------------------------

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.title ?? '').toLowerCase().includes(q)
    );
  }, [contacts, search]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const fieldsetId = React.useId();
  const searchId = React.useId();

  return (
    <div className='space-y-3'>
      {/* Trigger */}
      {!panelOpen && (
        // #2 — when locked the parent's revision hasn't caught up to our last
        // save yet (e.g. the refresh fetch failed). Show "Retry refresh" and
        // let the user re-trigger the parent's onSaved fetch instead of opening
        // the editor against stale data.
        <Button type='button' variant='outline' onClick={locked ? onSaved : handleOpen}>
          {locked ? 'Retry refresh' : 'Assign contacts'}
        </Button>
      )}

      {/* Inline panel */}
      {panelOpen && (
        <form
          onSubmit={handleSubmit}
          aria-label='Assign contacts to company'
          className='rounded-lg border border-input bg-background p-4 space-y-4'
        >
          {/* Search */}
          <div className='space-y-1'>
            <label htmlFor={searchId} className='text-sm font-medium text-foreground'>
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

          {/* Contact list as accessible fieldset */}
          <fieldset id={fieldsetId} className='space-y-2 border-0 p-0 m-0'>
            <legend className='text-sm font-medium text-foreground mb-2'>
              Select contacts to assign
            </legend>

            {listError && (
              <p role='alert' className='text-sm text-destructive'>
                {listError}{' '}
                <Button type='button' variant='ghost' onClick={() => void fetchPage(null)}>
                  Reload contacts
                </Button>
              </p>
            )}

            {!listError && contacts.length === 0 && !listLoading && (
              <p className='text-sm text-muted-foreground'>No contacts found for this company.</p>
            )}

            {filtered.length === 0 && contacts.length > 0 && (
              <p className='text-sm text-muted-foreground'>No contacts match your search.</p>
            )}

            <ul className='space-y-1 max-h-56 overflow-y-auto pr-1'>
              {filtered.map((contact) => {
                const checkId = `contact-check-${contact.id}`;
                const checked = selectedIds.has(contact.id);
                return (
                  <li key={contact.id}>
                    <label
                      htmlFor={checkId}
                      className='flex items-start gap-3 rounded-md px-2 py-1.5 cursor-pointer hover:bg-muted transition-colors pointer-coarse:min-h-11'
                    >
                      <input
                        id={checkId}
                        type='checkbox'
                        checked={checked}
                        onChange={() => handleToggle(contact.id)}
                        className='mt-0.5 size-4 shrink-0 accent-primary'
                      />
                      <span className='flex flex-col text-sm leading-snug'>
                        <span className='font-medium text-foreground'>{contact.name}</span>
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

            {/* Load more */}
            {nextCursor && !listLoading && (
              <Button
                type='button'
                variant='ghost'
                onClick={() => fetchPage(nextCursor)}
                className='mt-1'
              >
                Load more
              </Button>
            )}

            {listLoading && (
              <p className='text-sm text-muted-foreground' aria-live='polite'>
                Loading…
              </p>
            )}
          </fieldset>

          {/* Submit error */}
          {submitError && (
            <p role='alert' aria-live='assertive' className='text-sm text-destructive'>
              {submitError}
            </p>
          )}

          {/* #2 — the revision prop advanced while the panel was open: a
              concurrent writer saved. Block submit and ask the user to reopen. */}
          {panelStale && !submitError && (
            <p role='status' className='text-sm text-muted-foreground'>
              This panel is out of date. Cancel and reopen to edit the latest data.
            </p>
          )}

          {/* Actions */}
          <div className='flex items-center gap-2 pt-1'>
            <Button type='submit' disabled={submitPending || panelStale}>
              {submitPending ? 'Saving…' : 'Save'}
            </Button>
            <Button type='button' variant='outline' onClick={handleCancel} disabled={submitPending}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
