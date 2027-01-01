import type { Deal } from '@/features/sales/api';
import { dueBucket } from '@/features/sales/values';
import { cn } from '@/lib/utils';

const dueColor: Record<string, string> = { late: 'text-destructive', today: 'text-primary' };

/** One deal on the board. Drag it, or press Shift with an arrow key, to change its stage. */
export function DealCard({
  deal,
  timezone,
  onOpen,
  onMove
}: {
  deal: Deal;
  timezone: string;
  onOpen: () => void;
  onMove: (deal: Deal, offset: number) => void;
}) {
  const due = dueBucket(deal.dueAt, timezone);
  return (
    <div
      draggable
      tabIndex={0}
      role='button'
      data-deal={deal.id}
      aria-keyshortcuts='Shift+ArrowLeft Shift+ArrowRight'
      title='Shift + arrow keys move this deal'
      onClick={onOpen}
      onDragStart={(e) => e.dataTransfer.setData('text/plain', deal.id)}
      onKeyDown={(e) => {
        if (e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
          e.preventDefault();
          onMove(deal, e.key === 'ArrowRight' ? 1 : -1);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className='bg-card border rounded-xl p-3 min-h-11 cursor-pointer space-y-1 focus:ring-2 focus:ring-primary outline-none'
    >
      <div className='text-sm font-medium truncate'>{deal.name}</div>
      <div className='text-xs text-muted-foreground truncate'>{deal.companyName}</div>
      <div className='text-xs truncate'>
        {deal.salespersonName || 'Unassigned'}
        {deal.proposal ? ' · ' + deal.proposal.name + ' × ' + deal.proposal.units : ''}
      </div>
      <div className='flex justify-between text-xs'>
        <span>
          {deal.currency} {deal.value}
        </span>
        {deal.dueAt && <span className={cn(dueColor[due] ?? 'text-muted-foreground')}>{due}</span>}
      </div>
    </div>
  );
}
