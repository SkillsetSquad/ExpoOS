// No 'use client': server and client components both render these.
import Image from 'next/image';
import { cn } from '@/lib/utils';
import { statusLabels, type EventStatus } from '../event-types';

const statusDots: Record<EventStatus, string> = {
  DRAFT: 'bg-muted-foreground',
  PLANNING: 'bg-stage-new',
  PUBLISHED: 'bg-success',
  LIVE: 'bg-primary',
  COMPLETED: 'bg-teal',
  CANCELLED: 'bg-destructive'
};

export function StatusBadge({ status, className }: { status: EventStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        className
      )}
    >
      <span aria-hidden className={cn('size-2 rounded-full', statusDots[status])} />
      {statusLabels[status]}
    </span>
  );
}

/** The event's logo, or its initial when it has none. Decorative: the name is always beside it. */
export function EventLogo({
  url,
  name,
  className
}: {
  url: string | null | undefined;
  name: string;
  className?: string;
}) {
  const box = cn('bg-muted size-8 shrink-0 rounded-md', className);
  // Unoptimized: the image optimizer cannot send the session cookie these URLs require.
  return url ? (
    <Image
      unoptimized
      src={url}
      alt=''
      width={64}
      height={64}
      className={cn(box, 'object-contain')}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        box,
        'text-muted-foreground flex items-center justify-center text-xs font-semibold uppercase'
      )}
    >
      {name[0] ?? '?'}
    </span>
  );
}
