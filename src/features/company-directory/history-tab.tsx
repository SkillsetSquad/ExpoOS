'use client';
import { useCallback, useState } from 'react';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { channelLabels } from '@/features/companies/components/types';
import { usePagedList } from '@/features/companies/components/use-paged-list';
import { panelClass } from '@/features/workspace/components/form-styles';
import { listContacts, listInteractions } from './api';
import { LogInteractionForm } from './log-interaction-form';

export function HistoryTab({
  companyId,
  companyArchived
}: {
  companyId: string;
  companyArchived: boolean;
}) {
  const [logOpen, setLogOpen] = useState(false);
  const fetchHistory = useCallback(
    (after?: string) => listInteractions(companyId, after),
    [companyId]
  );
  const history = usePagedList(fetchHistory, {
    load: 'Could not load history.',
    more: 'Could not load more history. Reload the list.'
  });
  // The contacts the log form offers.
  const fetchContacts = useCallback(
    (after?: string) => listContacts(companyId, after),
    [companyId]
  );
  const contacts = usePagedList(fetchContacts, {
    load: 'Could not load contacts for interactions.',
    more: 'Could not load more contacts. Reload contacts.'
  });
  const { items } = history;

  if (items === null && !history.error) return <Skeleton className='h-32 w-full rounded-xl' />;
  if (items === null)
    return (
      <section className={panelClass}>
        <p role='alert'>{history.error}</p>
        <Button variant='outline' onClick={() => void history.reload()}>
          Retry
        </Button>
      </section>
    );

  return (
    <section className={panelClass + ' space-y-4'}>
      <div className='flex items-center justify-between'>
        <h2 className='text-base font-semibold'>History</h2>
        {!companyArchived && (
          <Button onClick={() => setLogOpen(true)}>
            <Icons.add aria-hidden />
            Log interaction
          </Button>
        )}
      </div>

      {history.error && (
        <p role='alert' className='text-destructive text-sm'>
          {history.error}{' '}
          <Button variant='ghost' onClick={() => void history.reload()}>
            Reload history
          </Button>
        </p>
      )}
      {contacts.error && (
        <p role='alert' className='text-destructive text-sm'>
          {contacts.error}{' '}
          <Button variant='ghost' onClick={() => void contacts.reload()}>
            Retry contacts
          </Button>
        </p>
      )}

      {!companyArchived && logOpen && (
        <LogInteractionForm
          companyId={companyId}
          contacts={contacts.items ?? []}
          contactsCursor={contacts.nextCursor}
          contactsLoading={contacts.loadingMore}
          onLoadMoreContacts={() => void contacts.loadMore()}
          onDone={() => {
            setLogOpen(false);
            void history.reload();
          }}
          onCancel={() => setLogOpen(false)}
        />
      )}

      {items.length === 0 ? (
        <p className='text-muted-foreground text-sm py-4 text-center border border-dashed rounded-lg'>
          No interactions yet.
        </p>
      ) : (
        <ol className='relative space-y-0 border-l border-border ml-2'>
          {items.map((item) => (
            <li key={item.id} className='pl-5 pb-5 relative'>
              <span className='absolute -left-1.5 top-1 size-3 rounded-full border-2 border-background bg-muted-foreground' />
              <p className='text-xs text-muted-foreground mb-0.5'>
                <span className='font-semibold text-foreground'>{channelLabels[item.channel]}</span>
                {' · '}
                {item.authorName}
                {' · '}
                {formatIsoDate(item.occurredAt)}
              </p>
              <p className='text-sm whitespace-pre-wrap'>{item.summary}</p>
            </li>
          ))}
        </ol>
      )}

      {history.nextCursor && (
        <Button
          variant='outline'
          disabled={history.loadingMore}
          onClick={() => void history.loadMore()}
        >
          Load more
        </Button>
      )}
    </section>
  );
}

/** Formats a full ISO timestamp (interactions) for display. */
function formatIsoDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('en', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return iso;
  }
}
