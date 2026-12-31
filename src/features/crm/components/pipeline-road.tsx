import Link from 'next/link';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';
import { formatRupees, formatRupeesShort, stages, type Lead, type StageId } from '../data/sample';

/**
 * The pipeline as a road to the event: one stop per stage. Stops filter the leads list when
 * `onSelect` is given, and otherwise link to it.
 */
export function PipelineRoad({
  leads,
  selected,
  onSelect,
  leadsPath
}: { leads: Lead[]; selected?: StageId | null } & (
  | { onSelect: (stage: StageId | null) => void; leadsPath?: never }
  | { leadsPath: string; onSelect?: never }
)) {
  return (
    <nav aria-label='Pipeline stages' className='bg-card overflow-hidden rounded-xl border'>
      <ul className='grid grid-cols-5'>
        {stages.map((stage) => {
          const inStage = leads.filter((item) => item.stage === stage.id);
          const total = inStage.reduce((sum, item) => sum + item.value, 0);
          const active = selected === stage.id;
          const className = cn(
            'focus-visible:ring-ring flex h-full w-full flex-col items-center gap-1 px-0.5 pt-3 pb-2 text-center outline-none transition-colors focus-visible:ring-3 focus-visible:ring-inset',
            active ? 'bg-selected text-selected-foreground' : 'hover:bg-muted'
          );
          const content = (
            <>
              <span className='text-xs font-medium sm:text-sm'>
                <span className='sm:hidden'>{stage.short}</span>
                <span className='hidden sm:inline'>{stage.label}</span>
              </span>
              <span className='text-2xl leading-none font-bold tabular-nums'>{inStage.length}</span>
              <span
                className={cn(
                  'text-xs tabular-nums',
                  active ? 'text-selected-foreground/80' : 'text-muted-foreground'
                )}
              >
                <span className='sm:hidden'>{formatRupeesShort(total)}</span>
                <span className='hidden sm:inline'>{formatRupees(total)}</span>
              </span>
            </>
          );
          return (
            <li key={stage.id} className='min-w-0'>
              {onSelect ? (
                <button
                  type='button'
                  aria-pressed={active}
                  className={className}
                  onClick={() => onSelect(active ? null : stage.id)}
                >
                  {content}
                </button>
              ) : (
                <Link className={className} href={`${leadsPath}?stage=${stage.id}`}>
                  {content}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {/* One stop per stage; the last one is the event itself. */}
      <div aria-hidden className='road-line grid h-7 grid-cols-5 items-center'>
        {stages.map((stage, index) => (
          <span
            key={stage.id}
            className={cn(
              'border-cream mx-auto grid place-items-center rounded-full border-2 transition-all',
              stage.dot,
              selected === stage.id ? 'size-6' : 'size-4',
              index === stages.length - 1 && 'size-6'
            )}
          >
            {index === stages.length - 1 && <Icons.flag className='text-cream size-3.5' />}
          </span>
        ))}
      </div>
    </nav>
  );
}
