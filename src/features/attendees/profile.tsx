'use client';
import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { TabBar } from '@/components/ui/tab-bar';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { request, personPath, type Profile, type Registration } from './api';
import { EntryList, EventsTab, NotesTab, OverviewTab } from './profile-tabs';

const Editor = dynamic(() => import('./editor'));
const Register = dynamic(() => import('./register'));

const TABS = [
  'overview',
  'events',
  'tickets',
  'payments',
  'activity',
  'communications',
  'notes'
] as const;

function LockPlaceholder({ label }: { label: string }) {
  return (
    <div className='text-muted-foreground bg-muted flex items-center gap-2 rounded-xl px-4 py-6 text-sm'>
      <span aria-hidden>🔒</span>
      <span>{label} — Available in a future phase</span>
    </div>
  );
}

export default function AttendeeProfile({ initial }: { initial: Profile }) {
  const router = useRouter();
  const id = initial.person.id;
  const [profile, setProfile] = useState(initial);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number]>('overview');
  const [panel, setPanel] = useState<'edit' | 'register' | null>(null);
  const [cancelReg, setCancelReg] = useState<Registration | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    try {
      const loaded = await request<Profile>('profile?id=' + id);
      if (loaded.person.id !== id) return router.replace(personPath(loaded.person.id));
      setProfile(loaded);
    } catch {
      setError('Failed to load profile.');
    }
  }, [id, router]);

  // The page may come back from the browser's history, so read it again.
  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function cancel() {
    if (!cancelReg || cancelling) return;
    setCancelling(true);
    setError('');
    try {
      await request('cancel', { registrationId: cancelReg.id }, cancelReg.eventId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel registration.');
    }
    // Closed either way: a message behind an open dialog cannot be read.
    setCancelReg(null);
    setCancelling(false);
    await load();
  }

  function saved() {
    setPanel(null);
    void load();
  }

  const { person, registrations, notes, activity, events } = profile;

  return (
    <PageShell
      title={`${person.firstName} ${person.lastName}`}
      description={person.email}
      actions={
        <div className='flex flex-wrap gap-2'>
          <Button variant='outline' onClick={() => router.push('/admin/dashboard/attendees')}>
            Attendees
          </Button>
          <Button variant='outline' onClick={() => setPanel('register')}>
            Register
          </Button>
          <Button onClick={() => setPanel('edit')}>Edit</Button>
        </div>
      }
    >
      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      )}
      <div className='overflow-x-auto'>
        <TabBar tabs={TABS} value={tab} onChange={setTab} />
      </div>
      {tab === 'overview' && <OverviewTab person={person} />}
      {tab === 'events' && <EventsTab registrations={registrations} onCancel={setCancelReg} />}
      {tab === 'tickets' && <LockPlaceholder label='Tickets' />}
      {tab === 'payments' && <LockPlaceholder label='Payments' />}
      {tab === 'activity' && <EntryList entries={activity} none='No activity yet' />}
      {tab === 'communications' && <LockPlaceholder label='Communications' />}
      {tab === 'notes' && <NotesTab notes={notes} personId={id} onAdded={load} />}

      {panel === 'edit' && (
        <Editor person={person} events={events} onClose={() => setPanel(null)} onSaved={saved} />
      )}
      {panel === 'register' && (
        <Register person={person} events={events} onClose={() => setPanel(null)} onSaved={saved} />
      )}
      {cancelReg && (
        <ConfirmDialog
          title='Cancel Registration'
          description={`Remove ${person.firstName} ${person.lastName} from ${cancelReg.eventName}? This cannot be undone.`}
          confirmLabel={cancelling ? 'Cancelling…' : 'Cancel Registration'}
          confirmDisabled={cancelling}
          onCancel={() => setCancelReg(null)}
          onConfirm={cancel}
        />
      )}
    </PageShell>
  );
}
