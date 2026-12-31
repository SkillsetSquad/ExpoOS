import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PageHeader } from './page-header';

/** The padding and heading that dashboard pages share. */
export function PageShell({
  className,
  children,
  ...header
}: ComponentProps<typeof PageHeader> & { className?: string; children?: ReactNode }) {
  return (
    <main className={cn('space-y-5 p-4 md:p-6', className)}>
      <PageHeader {...header} />
      {children}
    </main>
  );
}
