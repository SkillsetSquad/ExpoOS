import { Button } from '@/components/ui/button';
import type { Deal, Stage } from '@/features/sales/api';

/** Won and lost deals, folded away under the board. */
export function ClosedDeals({
  deals,
  open,
  onToggle,
  stageName,
  reopenTo,
  onOpen,
  onReopen
}: {
  deals: Deal[];
  open: boolean;
  onToggle: () => void;
  stageName: (id: string) => string;
  reopenTo: Stage | undefined;
  onOpen: (deal: Deal) => void;
  onReopen: (deal: Deal, stage: Stage) => void;
}) {
  return (
    <div className='bg-card border rounded-xl'>
      <button
        type='button'
        aria-expanded={open}
        className='w-full flex justify-between items-center px-4 h-11'
        onClick={onToggle}
      >
        <span className='font-medium text-primary'>Closed · Won / Lost ({deals.length})</span>
        <span aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className='border-t divide-y'>
          {deals.length === 0 && (
            <div className='p-4 text-muted-foreground text-sm'>No closed deals match.</div>
          )}
          {deals.map((deal) => (
            <div key={deal.id} className='flex justify-between items-center px-4 py-2 gap-2'>
              <button
                type='button'
                className='text-left flex-1 min-h-11'
                onClick={() => onOpen(deal)}
              >
                <div className='text-sm'>{deal.name}</div>
                <div className='text-xs text-muted-foreground'>
                  {stageName(deal.stageId)} · {deal.currency} {deal.value}
                  {deal.lostReason ? ` · ${deal.lostReason}` : ''}
                </div>
              </button>
              {reopenTo && (
                <Button variant='ghost' className='h-11' onClick={() => onReopen(deal, reopenTo)}>
                  Reopen
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
