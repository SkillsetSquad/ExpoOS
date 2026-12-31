import { Icons } from '@/components/icons';

export function SampleNotice() {
  return (
    <p className='border-marigold/60 bg-marigold/15 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm'>
      <Icons.info aria-hidden className='mt-0.5 size-4 shrink-0' />
      Sample data. Changes are not saved.
    </p>
  );
}
