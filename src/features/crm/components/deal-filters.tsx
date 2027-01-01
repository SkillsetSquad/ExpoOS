import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchSelect } from '@/components/ui/search-select';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/features/workspace/components/forms';
import type { Deal, Pipeline } from '@/features/sales/api';
import { dueBucket } from '@/features/sales/values';
import { cn } from '@/lib/utils';

export type Filters = {
  scope: 'all' | 'my';
  q: string;
  stageId: string;
  personId: string;
  packageId: string;
  due: '' | 'late' | 'today' | 'upcoming' | 'none';
  from: string;
  to: string;
};

export function filtersFromQuery(query: string): Filters {
  const params = new URLSearchParams(query);
  return {
    scope: params.get('scope') === 'my' ? 'my' : 'all',
    q: params.get('q') || '',
    stageId: params.get('stageId') || params.get('stage') || '',
    personId: params.get('personId') || '',
    packageId: params.get('packageId') || '',
    due: (params.get('due') as Filters['due']) || '',
    from: params.get('from') || '',
    to: params.get('to') || ''
  };
}

/** Every filter except the stage, which the board shows as columns. */
export function matchesDeal(deal: Deal, filters: Filters, pipeline: Pipeline) {
  const q = filters.q.toLowerCase();
  return (
    (filters.scope === 'all' || deal.salespersonId === pipeline.memberId) &&
    (!q ||
      [deal.name, deal.companyName, deal.contactName || ''].some((value) =>
        value.toLowerCase().includes(q)
      )) &&
    (!filters.personId || deal.salespersonId === filters.personId) &&
    (!filters.packageId || deal.proposal?.packageId === filters.packageId) &&
    (!filters.due || dueBucket(deal.dueAt, pipeline.timezone) === filters.due) &&
    (!filters.from || (!!deal.expectedClose && deal.expectedClose >= filters.from)) &&
    (!filters.to || (!!deal.expectedClose && deal.expectedClose <= filters.to))
  );
}

const choice = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name });
const dueOptions = [
  { value: '', label: 'Any due' },
  { value: 'late', label: 'Late' },
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'none', label: 'No date' }
];

export function DealFilters({
  filters,
  pipeline,
  onChange,
  onStageChange
}: {
  filters: Filters;
  pipeline: Pipeline;
  onChange: (change: Partial<Filters>) => void;
  onStageChange: (stageId: string) => void;
}) {
  const packages = new Map(
    pipeline.deals.flatMap((d) => (d.proposal ? [[d.proposal.packageId, d.proposal.name]] : []))
  );
  return (
    <div className='bg-card border rounded-xl p-3 grid grid-cols-2 lg:grid-cols-4 gap-2 items-end'>
      <div className='flex col-span-2 sm:col-span-1 border rounded-xl overflow-hidden'>
        {(['all', 'my'] as const).map((scope) => (
          <button
            key={scope}
            type='button'
            aria-pressed={filters.scope === scope}
            onClick={() => onChange({ scope })}
            className={cn(
              'px-3 h-11',
              filters.scope === scope && 'bg-selected text-selected-foreground'
            )}
          >
            {scope === 'all' ? 'All deals' : 'My deals'}
          </button>
        ))}
      </div>
      <Input
        aria-label='Search deals'
        className='h-11 min-w-0'
        placeholder='Search'
        value={filters.q}
        onChange={(e) => onChange({ q: e.target.value })}
      />
      <Field label='Salesperson'>
        <SearchSelect
          searchLabel='Salesperson'
          className='h-11'
          value={filters.personId}
          onValueChange={(personId) => onChange({ personId })}
          options={[{ id: '', name: 'Everyone' }, ...pipeline.people].map(choice)}
        />
      </Field>
      <Select
        aria-label='Package'
        className='h-11'
        value={filters.packageId}
        onValueChange={(packageId) => onChange({ packageId })}
        options={[
          { value: '', label: 'Any package' },
          ...Array.from(packages, ([value, label]) => ({ value, label }))
        ]}
      />
      <Select
        aria-label='Due'
        className='h-11'
        value={filters.due}
        onValueChange={(due) => onChange({ due: due as Filters['due'] })}
        options={dueOptions}
      />
      <Field label='Stage'>
        <Select
          options={[{ id: '', name: 'All stages' }, ...pipeline.stages].map(choice)}
          value={filters.stageId}
          onValueChange={onStageChange}
        />
      </Field>
      <Field label='Close from'>
        <DatePicker
          value={filters.from}
          onValueChange={(from) => onChange({ from })}
          max={filters.to || undefined}
        />
      </Field>
      <Field label='Close through'>
        <DatePicker
          value={filters.to}
          onValueChange={(to) => onChange({ to })}
          min={filters.from || undefined}
        />
      </Field>
    </div>
  );
}
