import { ReferenceNav } from '@/features/api/components/reference-nav';
import { referencePath } from '@/features/api/components/section-nav';
import { documentedGroups } from '@/features/api/registry';

export default function ReferenceLayout({ children }: { children: React.ReactNode }) {
  const groups = documentedGroups.map(({ id, title, operations }) => ({
    id,
    title,
    operations: operations.map((operation) => ({ id: operation.id, title: operation.title }))
  }));
  return (
    <div className='flex min-w-0 flex-col lg:flex-row lg:items-start'>
      <aside className='shrink-0 px-4 pt-4 md:px-6 md:pt-6 lg:w-72 lg:pr-0'>
        <details className='rounded-xl border p-2 lg:hidden'>
          <summary className='flex min-h-11 cursor-pointer items-center px-2 text-sm font-semibold'>
            All endpoints
          </summary>
          <ReferenceNav base={referencePath} groups={groups} />
        </details>
        <div className='hidden lg:block'>
          <ReferenceNav base={referencePath} groups={groups} />
        </div>
      </aside>
      <div className='min-w-0 flex-1'>{children}</div>
    </div>
  );
}
