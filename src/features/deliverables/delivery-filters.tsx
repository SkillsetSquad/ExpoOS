'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Select } from '@/components/ui/select';
import { Field } from '@/features/workspace/components/forms';
import type { Item } from './delivery-row';
import { APPROVAL_LABELS, STATUS_OPTIONS } from './labels';

export const noFilters = {
  search: '',
  status: '',
  approval: '',
  sponsor: '',
  owner: '',
  department: '',
  from: '',
  to: '',
  overdue: false
};
export type Filters = typeof noFilters;

export const departmentOf = (item: Item) => item.department ?? 'Unassigned';

export function matches(item: Item, filters: Filters) {
  const { search, status, approval, sponsor, owner, department, from, to, overdue } = filters;
  const query = search.toLowerCase();
  return (
    (!query ||
      [
        item.label,
        item.reference,
        item.dealName,
        item.packageName,
        item.companyName,
        item.department
      ].some((text) => text?.toLowerCase().includes(query))) &&
    (!status || item.status === status) &&
    (!approval || item.approval === approval) &&
    (!sponsor || item.companyId === sponsor) &&
    (!owner || item.ownerId === owner) &&
    (!department || departmentOf(item) === department) &&
    (!from || (!!item.deadline && item.deadline >= from)) &&
    (!to || (!!item.deadline && item.deadline <= to)) &&
    (!overdue || item.overdue)
  );
}

/** "All …" followed by each distinct value present in the list. */
const choices = (all: string, pairs: [string, string][]) => [
  { value: '', label: all },
  ...Array.from(new Map(pairs), ([value, label]) => ({ value, label }))
];

export function DeliveryFilters({
  items,
  filters,
  onChange,
  onRefresh,
  showSponsor
}: {
  items: Item[];
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
  onRefresh: () => void;
  showSponsor: boolean;
}) {
  const [showExtra, setShowExtra] = useState(false);

  return (
    <div className='space-y-2'>
      <div className='flex flex-wrap items-end gap-2'>
        <Input
          aria-label='Search deliverables'
          placeholder='Search deliverables…'
          value={filters.search}
          onChange={(e) => onChange({ search: e.target.value })}
          className='min-w-[160px] flex-1'
        />
        <Field label='Status'>
          <Select
            aria-label='Status'
            options={[{ value: '', label: 'All statuses' }, ...STATUS_OPTIONS]}
            value={filters.status}
            onValueChange={(status) => onChange({ status })}
          />
        </Field>
        <Field label='Approval'>
          <Select
            aria-label='Approval'
            options={choices('All approvals', Object.entries(APPROVAL_LABELS))}
            value={filters.approval}
            onValueChange={(approval) => onChange({ approval })}
          />
        </Field>
        <Button
          variant={filters.overdue ? 'destructive' : 'outline'}
          onClick={() => onChange({ overdue: !filters.overdue })}
        >
          {filters.overdue ? 'Show all dates' : 'Overdue only'}
        </Button>
        <Button variant='outline' onClick={() => setShowExtra((v) => !v)}>
          {showExtra ? 'Fewer filters' : 'More filters'}
        </Button>
        <Button variant='ghost' onClick={onRefresh}>
          Refresh
        </Button>
      </div>

      {showExtra && (
        <div className='flex flex-wrap items-end gap-2'>
          {showSponsor && (
            <Field label='Sponsor'>
              <SearchSelect
                searchLabel='Sponsor'
                value={filters.sponsor}
                onValueChange={(sponsor) => onChange({ sponsor })}
                options={choices(
                  'All sponsors',
                  items.map((i) => [i.companyId, i.companyName])
                )}
              />
            </Field>
          )}
          <Field label='Owner'>
            <SearchSelect
              searchLabel='Owner'
              value={filters.owner}
              onValueChange={(owner) => onChange({ owner })}
              options={choices(
                'All owners',
                items.flatMap((i): [string, string][] =>
                  i.ownerId && i.ownerName ? [[i.ownerId, i.ownerName]] : []
                )
              )}
            />
          </Field>
          <Field label='Department'>
            <SearchSelect
              searchLabel='Department'
              value={filters.department}
              onValueChange={(department) => onChange({ department })}
              options={choices(
                'All departments',
                items.map((i) => [departmentOf(i), departmentOf(i)])
              )}
            />
          </Field>
          <Field label='Deadline from'>
            <DatePicker value={filters.from} onValueChange={(from) => onChange({ from })} />
          </Field>
          <Field label='Deadline to'>
            <DatePicker value={filters.to} onValueChange={(to) => onChange({ to })} />
          </Field>
        </div>
      )}
    </div>
  );
}
