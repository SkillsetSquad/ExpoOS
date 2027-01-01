import { Button } from '@/components/ui/button';
import type { Deal } from '@/features/sales/api';
import { dueBucket, thousandths } from '@/features/sales/values';
import { DealCard } from './deal-card';

const columns = [
  ['name', 'Deal'],
  ['companyName', 'Company'],
  ['stageId', 'Stage'],
  ['salespersonName', 'Owner'],
  ['proposal', 'Package'],
  ['value', 'Value'],
  ['dueAt', 'Due'],
  ['expectedClose', 'Close']
] as const;
const pageSize = 15;

export type Sort = { key: (typeof columns)[number][0]; direction: 1 | -1 };

function compare(a: Deal, b: Deal, { key, direction }: Sort, stageName: (id: string) => string) {
  // Amounts in different currencies are grouped by currency rather than compared.
  if (key === 'value' && a.currency !== b.currency)
    return direction * a.currency.localeCompare(b.currency);
  const field = (deal: Deal) =>
    key === 'value'
      ? thousandths(deal.value)
      : key === 'stageId'
        ? stageName(deal.stageId)
        : key === 'proposal'
          ? (deal.proposal?.name ?? '')
          : (deal[key] ?? '');
  const left = field(a);
  const right = field(b);
  return left < right ? -direction : left > right ? direction : 0;
}

/** The list view: a sortable table, or cards on a phone, fifteen deals at a time. */
export function DealsTable({
  deals,
  stageName,
  timezone,
  sort,
  onSort,
  page,
  onPage,
  onOpen,
  onMove
}: {
  deals: Deal[];
  stageName: (id: string) => string;
  timezone: string;
  sort: Sort;
  onSort: (sort: Sort) => void;
  page: number;
  onPage: (page: number) => void;
  onOpen: (deal: Deal) => void;
  onMove: (deal: Deal, offset: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(deals.length / pageSize));
  const current = Math.min(page, pages - 1);
  const shown = deals
    .toSorted((a, b) => compare(a, b, sort, stageName))
    .slice(current * pageSize, (current + 1) * pageSize);
  return (
    <div className='bg-card border rounded-xl overflow-x-auto'>
      <div className='space-y-2 p-3 md:hidden'>
        {shown.map((deal) => (
          <div key={deal.id}>
            <DealCard deal={deal} timezone={timezone} onOpen={() => onOpen(deal)} onMove={onMove} />
            <p className='text-xs text-muted-foreground px-3'>
              {stageName(deal.stageId)} · Close {deal.expectedClose || '—'}
            </p>
          </div>
        ))}
      </div>
      <table className='hidden w-full text-sm md:table'>
        <thead className='text-muted-foreground border-b'>
          <tr>
            {columns.map(([key, title]) => (
              <th
                key={key}
                aria-sort={
                  sort.key !== key ? undefined : sort.direction === 1 ? 'ascending' : 'descending'
                }
                className='text-left px-3 py-2'
              >
                <button
                  type='button'
                  className='min-h-11'
                  onClick={() =>
                    onSort({ key, direction: sort.key === key && sort.direction === 1 ? -1 : 1 })
                  }
                >
                  {title}
                  {sort.key === key ? (sort.direction === 1 ? ' ▲' : ' ▼') : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((deal) => (
            <tr key={deal.id} className='border-b hover:bg-primary/5'>
              <td className='px-3 py-2'>
                <button
                  type='button'
                  className='min-h-11 text-primary'
                  onClick={() => onOpen(deal)}
                >
                  {deal.name}
                </button>
              </td>
              <td className='px-3 py-2'>{deal.companyName}</td>
              <td className='px-3 py-2'>{stageName(deal.stageId)}</td>
              <td className='px-3 py-2'>{deal.salespersonName || '—'}</td>
              <td className='px-3 py-2'>{deal.proposal?.name || '—'}</td>
              <td className='px-3 py-2'>
                {deal.currency} {deal.value}
              </td>
              <td className='px-3 py-2'>{deal.dueAt ? dueBucket(deal.dueAt, timezone) : '—'}</td>
              <td className='px-3 py-2'>{deal.expectedClose || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className='flex items-center justify-between p-3 text-sm text-muted-foreground'>
        <span>{deals.length} deals</span>
        <div className='flex gap-2 items-center'>
          <Button
            variant='ghost'
            className='h-11'
            disabled={current === 0}
            onClick={() => onPage(current - 1)}
          >
            Prev
          </Button>
          <span>
            {current + 1}/{pages}
          </span>
          <Button
            variant='ghost'
            className='h-11'
            disabled={current + 1 >= pages}
            onClick={() => onPage(current + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
