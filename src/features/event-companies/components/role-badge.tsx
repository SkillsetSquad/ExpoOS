import { roleLabels, type CompanyRole } from '@/features/companies/components/types';
import { cn } from '@/lib/utils';

export function RoleBadge({ role, className }: { role: CompanyRole; className?: string }) {
  return (
    <span
      className={cn(
        'bg-secondary text-secondary-foreground inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold',
        className
      )}
    >
      {roleLabels[role]}
    </span>
  );
}
