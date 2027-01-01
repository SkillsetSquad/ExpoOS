'use client';
import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import type { Contact } from '@/features/companies/components/types';
import { usePagedList } from '@/features/companies/components/use-paged-list';
import { panelClass } from '@/features/workspace/components/form-styles';
import { archiveContact, listContacts } from './api';

// Loaded on first use: its WhatsApp field carries the phone number data.
const ContactForm = dynamic(() => import('./contact-form').then((m) => m.ContactForm), {
  loading: () => <Skeleton className='h-64 w-full rounded-lg' />
});

export function ContactsTab({
  companyId,
  companyArchived
}: {
  companyId: string;
  companyArchived: boolean;
}) {
  const [editing, setEditing] = useState<Contact | null>(null);
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [actionError, setActionError] = useState('');
  const [asking, setAsking] = useState<Contact | null>(null);
  const fetchPage = useCallback(
    (after?: string) => listContacts(companyId, after, showArchived),
    [companyId, showArchived]
  );
  const list = usePagedList(fetchPage, {
    load: 'Could not load contacts.',
    more: 'Could not load more contacts. Reload the list.'
  });
  const contacts = list.items;
  const error = actionError || list.error;

  function reload() {
    setActionError('');
    void list.reload();
  }

  async function doArchive(c: Contact) {
    setAsking(null);
    try {
      await archiveContact(companyId, c.id, c.revision, !c.archivedAt);
      reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not change status.');
    }
  }

  if (contacts === null && !error) return <Skeleton className='h-32 w-full rounded-xl' />;
  if (contacts === null)
    return (
      <section className={panelClass}>
        <p role='alert'>{error}</p>
        <Button variant='outline' onClick={reload}>
          Retry
        </Button>
      </section>
    );

  return (
    <section className={panelClass + ' space-y-4'}>
      <div className='flex items-center justify-between gap-2'>
        <h2 className='text-base font-semibold'>Contacts</h2>
        <div className='flex items-center gap-3'>
          <label className='flex items-center gap-1.5 text-sm text-muted-foreground cursor-pointer select-none pointer-coarse:min-h-11'>
            <input
              type='checkbox'
              checked={showArchived}
              onChange={(e) => {
                setActionError('');
                setShowArchived(e.target.checked);
              }}
              className='rounded'
            />
            Show archived
          </label>
          {!companyArchived && !showArchived && (
            <Button
              onClick={() => {
                setEditing(null);
                setAdding(true);
              }}
            >
              <Icons.add aria-hidden />
              Add contact
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}{' '}
          <Button variant='ghost' onClick={reload}>
            Reload contacts
          </Button>
        </p>
      )}
      {asking && (
        <ConfirmDialog
          title={`${asking.archivedAt ? 'Restore' : 'Archive'} "${asking.name}"?`}
          confirmLabel={asking.archivedAt ? 'Restore' : 'Archive'}
          onConfirm={() => void doArchive(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
      {!companyArchived && (adding || editing) && (
        <ContactForm
          key={editing?.id ?? 'new'}
          companyId={companyId}
          contact={editing ?? undefined}
          onDone={() => {
            setAdding(false);
            setEditing(null);
            reload();
          }}
          onCancel={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      )}

      {contacts.length === 0 ? (
        <p className='text-muted-foreground text-sm py-4 text-center border border-dashed rounded-lg'>
          {showArchived ? 'No archived contacts.' : 'No active contacts yet.'}
        </p>
      ) : (
        <ul className='divide-y'>
          {contacts.map((c) => (
            <li key={c.id} className='flex items-start justify-between gap-3 py-3'>
              <div className='min-w-0'>
                <p className='font-medium text-sm'>{c.name}</p>
                {c.title && <p className='text-muted-foreground text-xs'>{c.title}</p>}
                <div className='flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-xs text-muted-foreground'>
                  {c.email && <span>{c.email}</span>}
                  {c.whatsapp && <span>{c.whatsapp}</span>}
                </div>
              </div>
              <div className='flex items-center gap-1 shrink-0'>
                {!companyArchived && !c.archivedAt && (
                  <Button
                    size='icon'
                    variant='ghost'
                    aria-label={`Edit ${c.name}`}
                    onClick={() => {
                      setAdding(false);
                      setEditing(c);
                    }}
                  >
                    <Icons.edit aria-hidden />
                  </Button>
                )}
                {!companyArchived && (
                  <Button
                    size='icon'
                    variant='ghost'
                    aria-label={c.archivedAt ? `Restore ${c.name}` : `Archive ${c.name}`}
                    onClick={() => setAsking(c)}
                  >
                    {c.archivedAt ? <Icons.refresh aria-hidden /> : <Icons.trash aria-hidden />}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {list.nextCursor && (
        <Button variant='outline' disabled={list.loadingMore} onClick={() => void list.loadMore()}>
          Load more
        </Button>
      )}
    </section>
  );
}
