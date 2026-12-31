import { Skeleton } from '@/components/ui/skeleton';

export default function CompaniesLoading() {
  return (
    <main className='space-y-5 p-4 md:p-6'>
      <Skeleton className='h-9 w-48' />
      <Skeleton className='h-4 w-72' />
      <div className='flex gap-2'>
        <Skeleton className='h-9 w-72' />
        <Skeleton className='h-9 w-36' />
        <Skeleton className='h-9 w-32' />
        <Skeleton className='h-9 w-32' />
      </div>
      <div className='space-y-2'>
        {[1, 2, 3, 4, 5].map((n) => (
          <Skeleton key={n} className='h-14 w-full rounded-xl' />
        ))}
      </div>
    </main>
  );
}
