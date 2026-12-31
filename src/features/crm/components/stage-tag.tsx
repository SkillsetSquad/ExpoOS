import { cn } from '@/lib/utils';
import { stages, type StageId } from '../data/sample';

export function StageTag({ stage }: { stage: StageId }) {
  const { label, dot } = stages.find((item) => item.id === stage)!;
  return (
    <span className='inline-flex items-center gap-1.5 whitespace-nowrap'>
      <span aria-hidden className={cn('size-2.5 rounded-full', dot)} />
      {label}
    </span>
  );
}

export function DueTag({ days, label }: { days: number; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-md px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        days < 0 && 'bg-destructive/10 text-destructive',
        days === 0 && 'bg-yellow text-ink',
        days > 0 && 'text-muted-foreground'
      )}
    >
      {label}
    </span>
  );
}
