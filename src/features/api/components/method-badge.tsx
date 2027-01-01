import { cn } from '@/lib/utils';

export function MethodBadge({ method }: { method: string }) {
  return (
    <span
      className={cn(
        'bg-secondary text-secondary-foreground inline-block w-14 shrink-0 rounded-md px-1.5 py-0.5 text-center font-mono text-xs font-semibold',
        method === 'DELETE' && 'text-destructive'
      )}
    >
      {method}
    </span>
  );
}
