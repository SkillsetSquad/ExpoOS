import { Button } from '@/components/ui/button';
import type { formVersions } from './service';

export type History = Awaited<ReturnType<typeof formVersions>>;
type Version = History['items'][number];

/** The published versions of one form, newest first. */
export function VersionHistory({
  history,
  tickets,
  busy,
  dirty,
  onPreview,
  onWithdraw,
  onMore
}: {
  history: History;
  tickets: { id: string; name: string }[];
  busy: boolean;
  /** Unsaved edits, which a withdrawal would lose. */
  dirty: boolean;
  onPreview: (version: Version) => void;
  onWithdraw: (versionId: string) => void;
  onMore: (after: string) => void;
}) {
  const scopes = ({ bindings }: Version) =>
    bindings
      .map((id) =>
        id ? (tickets.find((ticket) => ticket.id === id)?.name ?? 'Ticket type') : 'All tickets'
      )
      .join(', ');
  return (
    <section className='space-y-2'>
      <h2 className='text-base font-semibold'>Version history</h2>
      {!history.items.length && (
        <p className='text-muted-foreground text-sm'>No published versions.</p>
      )}
      {history.items.map((version) => (
        <div
          key={version.id}
          className='flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2'
        >
          <div>
            <p className='text-sm font-medium'>
              Version {version.version}
              {version.withdrawn ? ' (withdrawn)' : ''}
            </p>
            <p className='text-muted-foreground text-xs'>
              {scopes(version) || new Date(version.publishedAt).toLocaleDateString()}
            </p>
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button variant='outline' onClick={() => onPreview(version)}>
              Preview version {version.version}
            </Button>
            {!version.withdrawn && (
              <Button
                variant='ghost'
                disabled={busy || dirty}
                onClick={() => onWithdraw(version.id)}
              >
                Withdraw
              </Button>
            )}
          </div>
        </div>
      ))}
      {history.nextCursor && (
        <Button variant='outline' disabled={busy} onClick={() => onMore(history.nextCursor!)}>
          More versions
        </Button>
      )}
    </section>
  );
}
