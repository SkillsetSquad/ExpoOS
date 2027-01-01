import { Skeleton } from '@/components/ui/skeleton';

export default function CompanyProfileLoading() {
  return (
    <main className='space-y-5 p-4 md:p-6'>
      <Skeleton className='h-4 w-24' />
      <Skeleton className='h-9 w-64' />
      <div className='flex gap-4'>
        <Skeleton className='size-20 rounded-xl' />
        <div className='flex-1 space-y-2'>
          <Skeleton className='h-4 w-48' />
          <Skeleton className='h-4 w-32' />
        </div>
      </div>
      <Skeleton className='h-10 w-full' />
      <Skeleton className='h-64 w-full rounded-xl' />
    </main>
  );
}
