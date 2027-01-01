import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/calendar';
import { request, type Entry, type Person, type Registration } from './api';
import { sourceLabel } from './labels';
import { PersonPhoto } from './person-photo';
import { RegistrationDetails } from './registration-details';

// A fixed format: this tab is rendered on the server first, so both sides must agree.
const day = (iso: string) => formatDate(iso.slice(0, 10), { dateStyle: 'medium' });

const panel = 'bg-card rounded-xl border p-4';
const empty = 'text-muted-foreground py-6 text-center text-sm';

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div className='flex flex-col gap-0.5'>
      <span className='text-muted-foreground text-xs'>{label}</span>
      <span className='text-sm break-words'>{value}</span>
    </div>
  );
}

export function OverviewTab({ person }: { person: Person }) {
  return (
    <div className='space-y-4'>
      <div className={panel + ' flex items-center gap-4'}>
        <PersonPhoto person={person} className='size-16 text-2xl' />
        <div className='min-w-0'>
          <div className='text-lg font-semibold'>
            {person.firstName} {person.lastName}
          </div>
          <div className='text-muted-foreground text-sm break-words'>{person.email}</div>
          {person.verified && <span className='text-primary text-xs font-medium'>✓ Verified</span>}
        </div>
      </div>
      <div className={panel + ' grid grid-cols-1 gap-3 sm:grid-cols-2'}>
        <InfoRow label='Phone' value={person.phone} />
        <InfoRow label='Company' value={person.company} />
        <InfoRow label='Job Title' value={person.jobTitle} />
        <InfoRow label='Industry' value={person.industry} />
        <InfoRow label='Country' value={person.country} />
        <InfoRow label='State' value={person.state} />
        <InfoRow label='City' value={person.city} />
        <InfoRow label='Source' value={sourceLabel(person.source)} />
      </div>
      {person.socials.length > 0 && (
        <div className={panel + ' space-y-1'}>
          <div className='text-muted-foreground mb-2 text-xs'>Socials</div>
          {person.socials.map((url) => (
            <a
              key={url}
              href={url}
              target='_blank'
              rel='noreferrer'
              className='text-primary block truncate text-sm'
            >
              {url}
            </a>
          ))}
        </div>
      )}
      {person.tags.length > 0 && (
        <div className={panel}>
          <div className='text-muted-foreground mb-2 text-xs'>Tags</div>
          <div className='flex flex-wrap gap-1'>
            {person.tags.map((tag) => (
              <span key={tag} className='bg-muted rounded-full px-2 py-0.5 text-xs'>
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className={panel + ' grid grid-cols-1 gap-3 sm:grid-cols-2'}>
        <InfoRow label='Consent' value={person.consent ? 'Given' : 'Not given'} />
        <InfoRow label='Created' value={day(person.createdAt)} />
        <InfoRow label='Updated' value={day(person.updatedAt)} />
        <InfoRow label='Last Event' value={person.lastEvent} />
      </div>
    </div>
  );
}

const STATUS = {
  upcoming: 'Upcoming',
  undated: 'Undated',
  past: 'Previous',
  cancelled: 'Cancelled'
};

function RegistrationCard({
  reg,
  onCancel
}: {
  reg: Registration;
  onCancel: (reg: Registration) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className={panel + ' space-y-2'}>
      <div className='flex items-start justify-between gap-2'>
        <div className='min-w-0'>
          <div className='text-sm font-medium break-words'>{reg.eventName}</div>
          <div className='text-muted-foreground text-xs'>
            {reg.startDate ? day(reg.startDate) : 'No date set'} · Registered{' '}
            {new Date(reg.registeredAt).toLocaleDateString()}
          </div>
          <div className='text-muted-foreground mt-1 text-xs'>{STATUS[reg.status]}</div>
        </div>
        <div className='flex shrink-0 gap-2'>
          <Button variant='ghost' onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Less' : 'History'}
          </Button>
          {!reg.cancelledAt && (
            <Button variant='ghost' className='text-destructive' onClick={() => onCancel(reg)}>
              Cancel
            </Button>
          )}
        </div>
      </div>
      {expanded && <RegistrationDetails snapshot={reg.snapshot} answers={reg.answers} />}
    </div>
  );
}

export function EventsTab({
  registrations,
  onCancel
}: {
  registrations: Registration[];
  onCancel: (reg: Registration) => void;
}) {
  const groups = [
    { title: 'Upcoming', statuses: ['upcoming', 'undated'] },
    { title: 'Previous', statuses: ['past'] },
    { title: 'Cancelled', statuses: ['cancelled'] }
  ].map(({ title, statuses }) => ({
    title,
    items: registrations.filter((r) => statuses.includes(r.status))
  }));
  if (!registrations.length) return <p className={empty}>No registrations yet</p>;
  return (
    <div className='space-y-4'>
      {groups.map(
        ({ title, items }) =>
          items.length > 0 && (
            <section key={title} className='space-y-2'>
              <h2 className='text-base font-semibold'>{title}</h2>
              {items.map((reg) => (
                <RegistrationCard key={reg.id} reg={reg} onCancel={onCancel} />
              ))}
            </section>
          )
      )}
    </div>
  );
}

export function EntryList({ entries, none }: { entries: Entry[]; none: string }) {
  if (!entries.length) return <p className={empty}>{none}</p>;
  return (
    <ul className='space-y-2'>
      {entries.map((entry, i) => (
        <li key={i} className='bg-card rounded-xl border p-3'>
          <div className='text-sm break-words whitespace-pre-wrap'>{entry.text}</div>
          <div className='text-muted-foreground mt-1 text-xs'>
            {entry.actor} · {new Date(entry.at).toLocaleString()}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function NotesTab({
  notes,
  personId,
  onAdded
}: {
  notes: Entry[];
  personId: string;
  onAdded: () => void;
}) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function add() {
    if (!text.trim()) return;
    setSaving(true);
    setError('');
    try {
      await request('note', { id: personId, text: text.trim() });
      setText('');
      onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className='space-y-4'>
      <div className={panel + ' space-y-2'}>
        <textarea
          aria-label='Note'
          className='focus:ring-primary min-h-20 w-full resize-none rounded-lg border bg-transparent p-2 text-base focus:ring-1 focus:outline-none md:text-sm'
          placeholder='Add a note…'
          maxLength={5000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {error && (
          <p role='alert' className='text-destructive text-xs'>
            {error}
          </p>
        )}
        <div className='flex justify-end'>
          <Button disabled={saving || !text.trim()} onClick={add}>
            {saving ? 'Saving…' : 'Add Note'}
          </Button>
        </div>
      </div>
      <EntryList entries={notes} none='No notes yet' />
    </div>
  );
}
