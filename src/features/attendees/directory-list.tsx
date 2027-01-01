import Link from 'next/link';
import { personPath, type Person } from './api';
import { sourceLabel } from './labels';
import { PersonPhoto } from './person-photo';

function Tags({ tags, limit }: { tags: string[]; limit: number }) {
  if (!tags.length) return null;
  return (
    <span className='flex flex-wrap gap-1'>
      {tags.slice(0, limit).map((tag) => (
        <span key={tag} className='bg-muted rounded px-1.5 py-0.5 text-xs'>
          {tag}
        </span>
      ))}
      {tags.length > limit && (
        <span className='text-muted-foreground text-xs'>+{tags.length - limit}</span>
      )}
    </span>
  );
}

function SelectBox({
  label,
  checked,
  onChange
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className='flex size-11 shrink-0 cursor-pointer items-center justify-center'>
      <input type='checkbox' aria-label={label} checked={checked} onChange={onChange} />
    </label>
  );
}

/** A table from medium screens up, and cards below that. */
export function DirectoryList({
  items,
  selected,
  onToggle,
  onToggleAll
}: {
  items: Person[];
  selected: ReadonlyMap<string, Person>;
  onToggle: (person: Person) => void;
  /** Left out when only one person may be chosen. */
  onToggleAll?: (checked: boolean) => void;
}) {
  const empty = 'No attendees found.';
  return (
    <>
      <div className='bg-card hidden overflow-x-auto rounded-xl border md:block'>
        <table className='w-full text-sm'>
          <thead>
            <tr className='text-muted-foreground border-b'>
              <th className='w-11 px-1'>
                {onToggleAll && (
                  <SelectBox
                    label='Select all on this page'
                    checked={items.length > 0 && items.every((p) => selected.has(p.id))}
                    onChange={() => onToggleAll(!items.every((p) => selected.has(p.id)))}
                  />
                )}
              </th>
              {['Name', 'Email', 'Company', 'Tags', 'Last Event', 'Source'].map((heading) => (
                <th key={heading} className='px-3 py-2 text-left'>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((person) => (
              <tr
                key={person.id}
                className='hover:bg-muted/40 border-b transition-colors last:border-0'
              >
                <td className='px-1'>
                  <SelectBox
                    label={'Select ' + person.email}
                    checked={selected.has(person.id)}
                    onChange={() => onToggle(person)}
                  />
                </td>
                <td className='px-3 py-2'>
                  <Link
                    href={personPath(person.id)}
                    className='text-primary flex min-h-11 items-center gap-2 hover:underline'
                  >
                    <PersonPhoto person={person} className='size-7 text-xs' />
                    {person.firstName} {person.lastName}
                  </Link>
                </td>
                <td className='text-muted-foreground px-3 py-2'>{person.email}</td>
                <td className='text-muted-foreground px-3 py-2'>{person.company}</td>
                <td className='px-3 py-2'>
                  <Tags tags={person.tags} limit={3} />
                </td>
                <td className='text-muted-foreground px-3 py-2 text-xs'>
                  {person.lastEvent ?? '—'}
                </td>
                <td className='text-muted-foreground px-3 py-2 text-xs'>
                  {sourceLabel(person.source)}
                </td>
              </tr>
            ))}
            {!items.length && (
              <tr>
                <td colSpan={7} className='text-muted-foreground px-3 py-8 text-center'>
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className='flex flex-col gap-2 md:hidden'>
        {items.map((person) => (
          <div key={person.id} className='bg-card flex items-start gap-1 rounded-xl border p-2'>
            <SelectBox
              label={'Select ' + person.email}
              checked={selected.has(person.id)}
              onChange={() => onToggle(person)}
            />
            <Link href={personPath(person.id)} className='min-w-0 flex-1 space-y-1 py-1'>
              <span className='flex items-center gap-2'>
                <PersonPhoto person={person} className='text-sm' />
                <span className='min-w-0'>
                  <span className='text-primary block truncate font-medium'>
                    {person.firstName} {person.lastName}
                  </span>
                  <span className='text-muted-foreground block truncate text-xs'>
                    {person.email}
                  </span>
                </span>
              </span>
              {person.company && (
                <span className='text-muted-foreground block text-xs'>
                  {person.company}
                  {person.jobTitle ? ` · ${person.jobTitle}` : ''}
                </span>
              )}
              {person.lastEvent && (
                <span className='text-muted-foreground block text-xs'>
                  Last: {person.lastEvent}
                </span>
              )}
              <Tags tags={person.tags} limit={4} />
            </Link>
          </div>
        ))}
        {!items.length && <p className='text-muted-foreground py-8 text-center'>{empty}</p>}
      </div>
    </>
  );
}
