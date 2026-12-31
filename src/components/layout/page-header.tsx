import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  description,
  actions,
  compact
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Hides the description on phones, where the work below needs the height. */
  compact?: boolean;
}) {
  return (
    <div className='flex flex-wrap items-end justify-between gap-3'>
      <div className='min-w-0'>
        <h1 className='font-display text-3xl leading-tight text-balance'>{title}</h1>
        {description && (
          <p
            className={cn(
              'text-muted-foreground mt-1 text-sm break-words',
              compact && 'hidden sm:block'
            )}
          >
            {description}
          </p>
        )}
      </div>
      {actions}
    </div>
  );
}
