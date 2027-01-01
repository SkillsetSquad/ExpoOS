'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export type NavGroupLinks = {
  id: string;
  title: string;
  operations: { id: string; title: string }[];
};

const linkClass =
  'hover:bg-muted flex items-center rounded-md px-2 py-1.5 text-sm pointer-coarse:min-h-11';

export function ReferenceNav({ base, groups }: { base: string; groups: NavGroupLinks[] }) {
  const path = usePathname();
  return (
    <nav aria-label='Endpoints' className='space-y-1'>
      <Link
        href={base}
        aria-current={path === base ? 'page' : undefined}
        className={cn(linkClass, path === base && 'bg-muted font-semibold')}
      >
        Guide
      </Link>
      {groups.map((group) => {
        const open = path.startsWith(base + '/' + group.id + '/');
        return (
          // Remounts when the current group changes, so following a link opens it.
          <details key={group.id + String(open)} open={open || undefined}>
            <summary className={cn(linkClass, 'cursor-pointer font-semibold')}>
              {group.title}
            </summary>
            <ul className='border-border ml-3 border-l pl-2'>
              {group.operations.map((operation) => {
                const href = base + '/' + group.id + '/' + operation.id;
                return (
                  <li key={operation.id}>
                    <Link
                      href={href}
                      // On a phone the whole list sits in a fold above the page.
                      onClick={(event) =>
                        event.currentTarget.closest('details.lg\\:hidden')?.removeAttribute('open')
                      }
                      aria-current={path === href ? 'page' : undefined}
                      className={cn(linkClass, path === href && 'bg-muted font-semibold')}
                    >
                      {operation.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </nav>
  );
}
