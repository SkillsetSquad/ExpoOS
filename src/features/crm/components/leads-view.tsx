'use client';
import { useState } from 'react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { Icons } from '@/components/icons';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  dueLabel,
  formatRupees,
  sampleLeads,
  stageIds,
  stages,
  type StageId
} from '../data/sample';
import { PipelineRoad } from './pipeline-road';
import { SampleNotice } from './sample-notice';
import { DueTag, StageTag } from './stage-tag';

type Sort = 'due' | 'value';

export function LeadsView() {
  const [leads, setLeads] = useState(sampleLeads);
  const [stage, setStage] = useQueryState('stage', parseAsStringLiteral(stageIds));
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('due');
  const [openId, setOpenId] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);

  const open = (id: string) => {
    setOpenId(id);
    setLastId(id);
  };

  const needle = search.trim().toLowerCase();
  const rows = leads
    .filter((item) => !stage || item.stage === stage)
    .filter((item) =>
      [item.company, item.contact, item.owner, item.interest].some((field) =>
        field.toLowerCase().includes(needle)
      )
    )
    .toSorted((a, b) => (sort === 'due' ? a.due - b.due : b.value - a.value));
  // The last opened lead stays rendered while the sheet animates out.
  const current = leads.find((item) => item.id === lastId);

  const sortHead = (key: Sort, label: string, className?: string) => (
    <TableHead aria-sort={sort === key ? (key === 'due' ? 'ascending' : 'descending') : 'none'}>
      <button
        type='button'
        onClick={() => setSort(key)}
        className={`focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm font-semibold outline-none focus-visible:ring-3 ${className ?? ''}`}
      >
        {label}
        {sort === key &&
          (key === 'due' ? (
            <Icons.chevronUp aria-hidden className='size-3.5' />
          ) : (
            <Icons.chevronDown aria-hidden className='size-3.5' />
          ))}
      </button>
    </TableHead>
  );

  return (
    <main className='space-y-4 p-4 md:p-6'>
      <PageHeader title='Leads' description='Exhibitors and sponsors on the way to booking.' />
      <SampleNotice />
      <PipelineRoad leads={leads} selected={stage} onSelect={(next) => void setStage(next)} />

      <div className='flex flex-wrap items-center gap-3'>
        <div className='relative w-full sm:w-72'>
          <Icons.search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2'
          />
          <Input
            type='search'
            aria-label='Search leads'
            placeholder='Company, contact, owner'
            className='pl-8'
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <p aria-live='polite' className='text-muted-foreground text-sm'>
          {rows.length} of {leads.length} leads
        </p>
        {(stage || search) && (
          <Button
            variant='ghost'
            onClick={() => {
              setSearch('');
              void setStage(null);
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className='rounded-xl border border-dashed p-8 text-center text-sm'>
          No leads match. Try another name, or clear the filters.
        </p>
      ) : (
        <>
          <div className='bg-card hidden overflow-hidden rounded-xl border md:block'>
            <Table>
              <TableHeader className='bg-muted'>
                <TableRow>
                  <TableHead className='pl-4 font-semibold'>Company</TableHead>
                  <TableHead className='font-semibold'>Stage</TableHead>
                  <TableHead className='font-semibold'>Interest</TableHead>
                  {sortHead('value', 'Value')}
                  <TableHead className='font-semibold'>Owner</TableHead>
                  {sortHead('due', 'Follow-up')}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((item) => (
                  <TableRow key={item.id} className='cursor-pointer' onClick={() => open(item.id)}>
                    <TableCell className='py-2.5 pl-4'>
                      <button
                        type='button'
                        className='focus-visible:ring-ring rounded-sm text-left font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-3'
                      >
                        {item.company}
                      </button>
                      <div className='text-muted-foreground text-xs'>{item.contact}</div>
                    </TableCell>
                    <TableCell>
                      <StageTag stage={item.stage} />
                    </TableCell>
                    <TableCell>{item.interest}</TableCell>
                    <TableCell className='tabular-nums'>{formatRupees(item.value)}</TableCell>
                    <TableCell>{item.owner}</TableCell>
                    <TableCell>
                      <DueTag days={item.due} label={dueLabel(item.due)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className='space-y-2 md:hidden'>
            {rows.map((item) => (
              <li key={item.id}>
                <button
                  type='button'
                  onClick={() => open(item.id)}
                  className='bg-card focus-visible:ring-ring w-full space-y-2 rounded-xl border p-3 text-left outline-none focus-visible:ring-3'
                >
                  <span className='flex items-start justify-between gap-2'>
                    <span className='min-w-0'>
                      <span className='block truncate font-semibold'>{item.company}</span>
                      <span className='text-muted-foreground block text-sm'>{item.contact}</span>
                    </span>
                    <DueTag days={item.due} label={dueLabel(item.due)} />
                  </span>
                  <span className='flex flex-wrap items-center justify-between gap-2 text-sm'>
                    <StageTag stage={item.stage} />
                    <span className='tabular-nums'>{formatRupees(item.value)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Sheet open={openId !== null} onOpenChange={(next) => !next && setOpenId(null)}>
        <SheetContent>
          {current && (
            <>
              <SheetHeader>
                <SheetTitle className='pr-8 text-xl font-bold'>{current.company}</SheetTitle>
                <SheetDescription>
                  {current.contact} · {current.email}
                </SheetDescription>
              </SheetHeader>
              <div className='space-y-5 px-4'>
                <label className='block space-y-1.5'>
                  <span className='text-sm font-semibold'>Stage</span>
                  <NativeSelect
                    className='w-full'
                    value={current.stage}
                    onChange={(event) =>
                      setLeads((all) =>
                        all.map((item) =>
                          item.id === current.id
                            ? { ...item, stage: event.target.value as StageId }
                            : item
                        )
                      )
                    }
                  >
                    {stages.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
                <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm'>
                  <dt className='text-muted-foreground'>Interest</dt>
                  <dd>{current.interest}</dd>
                  <dt className='text-muted-foreground'>Value</dt>
                  <dd className='tabular-nums'>{formatRupees(current.value)}</dd>
                  <dt className='text-muted-foreground'>Owner</dt>
                  <dd>{current.owner}</dd>
                  <dt className='text-muted-foreground'>Follow-up</dt>
                  <dd>
                    <DueTag days={current.due} label={dueLabel(current.due)} />
                  </dd>
                </dl>
                <div className='bg-muted rounded-lg p-3 text-sm'>
                  <h2 className='mb-1 font-semibold'>Latest note</h2>
                  <p>{current.note}</p>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}
