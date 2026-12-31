import { cn } from '@/lib/utils';
import type { CompanyRole } from '../types';

const roleLabels: Record<CompanyRole, string> = {
  SPONSOR: 'Sponsor',
  EXHIBITOR: 'Exhibitor',
  BOTH: 'Sponsor + Exhibitor'
};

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

export const roleOptions: { value: CompanyRole; label: string }[] = [
  { value: 'EXHIBITOR', label: roleLabels.EXHIBITOR },
  { value: 'SPONSOR', label: roleLabels.SPONSOR },
  { value: 'BOTH', label: roleLabels.BOTH }
];
