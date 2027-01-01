import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { Option } from './api';
import { sourceLabel } from './labels';

export const defaultFilters = {
  q: '',
  tag: '',
  industry: '',
  country: '',
  eventId: '',
  source: '',
  sort: 'name',
  direction: 'asc'
};
export type Filters = typeof defaultFilters;

export function filterQuery(filters: Filters, page: number) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set('page', String(page));
  return params.toString();
}

const textFilters = [
  { key: 'q', label: 'Search name, email, phone, company…', className: 'max-w-72 min-w-48 flex-1' },
  { key: 'tag', label: 'Tag', className: 'w-32' },
  { key: 'industry', label: 'Industry', className: 'w-36' },
  { key: 'country', label: 'Country', className: 'w-32' }
] as const;

const SORT_OPTIONS = [
  { value: 'name', label: 'Name' },
  { value: 'email', label: 'Email' },
  { value: 'createdAt', label: 'Created' },
  { value: 'updatedAt', label: 'Updated' }
];

const DIRECTION_OPTIONS = [
  { value: 'asc', label: 'Asc' },
  { value: 'desc', label: 'Desc' }
];

export function DirectoryFilters({
  filters,
  events,
  sources,
  onChange
}: {
  filters: Filters;
  events: Option[];
  sources: string[];
  onChange: (changed: Partial<Filters>) => void;
}) {
  const selects = [
    {
      key: 'eventId',
      label: 'Event',
      className: 'w-40',
      options: [
        { value: '', label: 'All Events' },
        ...events.map((event) => ({ value: event.id, label: event.name }))
      ]
    },
    {
      key: 'source',
      label: 'Source',
      className: 'w-36',
      options: [
        { value: '', label: 'All Sources' },
        ...sources.map((source) => ({ value: source, label: sourceLabel(source) }))
      ]
    },
    { key: 'sort', label: 'Sort by', className: 'w-36', options: SORT_OPTIONS },
    { key: 'direction', label: 'Direction', className: 'w-28', options: DIRECTION_OPTIONS }
  ] as const;
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {textFilters.map(({ key, label, className }) => (
        <Input
          key={key}
          aria-label={label}
          placeholder={label}
          className={className}
          value={filters[key]}
          onChange={(e) => onChange({ [key]: e.target.value })}
        />
      ))}
      {selects.map(({ key, label, className, options }) => (
        <Select
          key={key}
          aria-label={label}
          className={className + ' min-w-0'}
          options={[...options]}
          value={filters[key]}
          onValueChange={(value) => onChange({ [key]: value })}
        />
      ))}
    </div>
  );
}
