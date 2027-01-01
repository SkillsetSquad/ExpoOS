import Link from 'next/link';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';
import type { Deal, Stage } from '@/features/sales/api';
import { stageTotals } from '@/features/sales/values';
const dots = [
  'bg-stage-new',
  'bg-stage-contacted',
  'bg-stage-proposal',
  'bg-stage-negotiating',
  'bg-stage-booked'
];

/**
 * The pipeline as a road to the event: one stop per stage. Stops filter the leads list when
 * `onSelect` is given, and otherwise link to it.
 */
export function PipelineRoad({
  stages,
  leads,
  selected,
  onSelect,
  onMove,
  leadsPath
}: {
  onMove?: (deal: Deal, stage: Stage) => void;
  stages: Stage[];
  leads: Deal[];
  selected?: string | null;
} & (
  | { onSelect: (stage: string | null) => void; leadsPath?: never }
  | { leadsPath: string; onSelect?: never }
)) {
  const style = { gridTemplateColumns: 'repeat(' + stages.length + ',minmax(8rem,1fr))' };
  return (
    <nav aria-label='Pipeline stages' className='bg-card overflow-x-auto rounded-xl border'>
      <div className='min-w-full w-max'>
        <ul className='grid' style={style}>
          {stages.map((stage) => {
            const inStage = leads.filter((item) => item.stageId === stage.id);
            const total = stageTotals(inStage);
            const active = selected === stage.id;
            const className = cn(
              'focus-visible:ring-ring flex h-full w-full flex-col items-center gap-1 px-0.5 pt-3 pb-2 text-center outline-none transition-colors focus-visible:ring-3 focus-visible:ring-inset',
              active ? 'bg-selected text-selected-foreground' : 'hover:bg-muted'
            );
            const content = (
              <>
                <span className='text-xs font-medium sm:text-sm'>{stage.name}</span>
                <span className='text-2xl leading-none font-bold tabular-nums'>
                  {inStage.length}
                </span>
                <span
                  className={cn(
                    'text-xs tabular-nums',
                    active ? 'text-selected-foreground/80' : 'text-muted-foreground'
                  )}
                >
                  {total}
                </span>
              </>
            );
            return (
              <li key={stage.id} className='min-w-0 max-w-64 break-words'>
                {onSelect ? (
                  <button
                    type='button'
                    aria-pressed={active}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const deal = leads.find((d) => d.id === e.dataTransfer.getData('text/plain'));
                      if (deal) onMove?.(deal, stage);
                    }}
                    className={className}
                    onClick={() => onSelect(active ? null : stage.id)}
                  >
                    {content}
                  </button>
                ) : (
                  <Link className={className} href={`${leadsPath}?stageId=${stage.id}`}>
                    {content}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
        {/* One stop per stage; the last one is the event itself. */}
        <div aria-hidden className='road-line grid h-7 items-center' style={style}>
          {stages.map((stage, index) => (
            <span
              key={stage.id}
              className={cn(
                'border-cream mx-auto grid place-items-center rounded-full border-2 transition-all',
                dots[index % dots.length],
                selected === stage.id ? 'size-6' : 'size-4',
                index === stages.length - 1 && 'size-6'
              )}
            >
              {index === stages.length - 1 && <Icons.flag className='text-cream size-3.5' />}
            </span>
          ))}
        </div>
      </div>
    </nav>
  );
}
