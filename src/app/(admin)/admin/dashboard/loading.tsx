import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <main className='space-y-5 p-4 md:p-6' aria-busy>
      <span className='sr-only' role='status'>
        Loading
      </span>
      <Skeleton className='h-9 w-48' />
      <Skeleton className='h-40 w-full rounded-xl' />
      <Skeleton className='h-40 w-full rounded-xl' />
    </main>
  );
}
