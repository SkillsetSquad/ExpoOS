import { cn } from '@/lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-lg bg-yellow font-display text-lg leading-none text-ink',
        className
      )}
    >
      E
    </span>
  );
}
