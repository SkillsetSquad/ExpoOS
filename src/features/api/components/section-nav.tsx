import Link from 'next/link';
import { dashboard } from '@/features/workspace/model';
import { cn } from '@/lib/utils';

export const apiPath = dashboard + '/api';
export const referencePath = apiPath + '/reference';

const tabs = [
  { label: 'Keys', href: apiPath },
  { label: 'Reference', href: referencePath }
];

export function SectionNav({ current }: { current: 'Keys' | 'Reference' }) {
  return (
    <nav className='flex gap-1 border-b' aria-label='API sections'>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.label === current ? 'page' : undefined}
          className={cn(
            '-mb-px inline-flex items-center rounded-t-md border-b-2 px-3 py-2 text-sm font-medium pointer-coarse:min-h-11',
            tab.label === current
              ? 'border-primary text-foreground'
              : 'text-muted-foreground hover:text-foreground border-transparent'
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
