'use client';
import { useCallback, useEffect, useRef, useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { PageHeader } from '@/components/layout/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import { controlClass } from '@/components/ui/picker-styles';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { panelClass } from '@/features/workspace/components/form-styles';
import { Field } from '@/features/workspace/components/forms';
import { today, formatDate as formatCalDate } from '@/lib/calendar';
import { cn } from '@/lib/utils';
import {
  archiveCompany,
  archiveContact,
  getCompanyProfile,
  listContacts,
  listInteractions,
  logInteraction,
  saveContact,
  uploadLogo
} from './api';
import { CompanyFormSheet } from './company-form-sheet';
import { WhatsAppField } from './whatsapp-field';
import type { CompanyProfile, Contact, Interaction } from './types';
import { channelLabels, roleLabels } from './types';
import { SponsorshipPanel, type PendingPayment } from './sponsorship-panel';

type Tab = 'overview' | 'contacts' | 'history' | 'sponsorship';

const textareaClass = cn(controlClass, 'h-auto resize-none py-1.5 pointer-coarse:h-auto');

export function CompanyProfileView({ companyId, userId }: { companyId: string; userId: string }) {
  const router = useRouter();
  // null = initial loading, 'error' = failed, CompanyProfile = loaded
  const [profile, setProfile] = useState<CompanyProfile | 'error' | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(null);
  const paymentInFlightRef = useRef(false);
  // Shared ledger generation: incremented each time a payment is confirmed so the
  // sponsorship panel knows to refresh even if it was mounted before the transaction.
  const [ledgerGen, setLedgerGen] = useState(0);

  const reload = useCallback(
    async (cancelled?: { current: boolean }) => {
      try {
        const p = await getCompanyProfile(companyId);
        if (!cancelled?.current) setProfile(p);
      } catch {
        if (!cancelled?.current) setProfile('error');
      }
    },
    [companyId]
  );

  useEffect(() => {
    const c = { current: false };
    queueMicrotask(() => {
      if (!c.current) void reload(c);
    });
    return () => {
      c.current = true;
    };
  }, [reload]);

  async function toggleArchive() {
    if (!profile || profile === 'error') return;
    setAsking(false);
    setArchiveError('');
    setArchiving(true);
    try {
      await archiveCompany(profile.id, profile.revision, !profile.archivedAt);
      setProfile(null); // triggers loading skeleton while refreshing
      await reload();
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : 'Could not change status.');
    } finally {
      setArchiving(false);
    }
  }

  if (profile === null) return <ProfileSkeleton />;

  if (profile === 'error') {
    return (
      <main className='p-6'>
        <p className='text-destructive'>Could not load company.</p>
        <Button
          variant='outline'
          className='mt-3'
          onClick={() => router.push('/admin/dashboard/companies')}
        >
          Back to Companies
        </Button>
      </main>
    );
  }

  return (
    <main className='space-y-5 p-4 md:p-6'>
      {/* Back link */}
      <Link
        href='/admin/dashboard/companies'
        className='text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 pointer-coarse:min-h-11'
      >
        <Icons.chevronLeft aria-hidden className='size-3.5' />
        Companies
      </Link>

      {/* Header */}
      <PageHeader
        title={profile.name}
        description={
          <>
            {profile.archivedAt && (
              <span className='mr-2 inline-flex rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground'>
                Archived
              </span>
            )}
            {profile.website && (
              <a
                href={profile.website}
                target='_blank'
                rel='noopener noreferrer'
                className='text-primary hover:underline underline-offset-4'
              >
                {profile.website.replace(/^https?:\/\//, '')}
              </a>
            )}
          </>
        }
        actions={
          <div className='flex flex-wrap gap-2'>
            {!profile.archivedAt && (
              <Button variant='outline' onClick={() => setEditOpen(true)}>
                <Icons.edit aria-hidden />
                Edit
              </Button>
            )}
            <LoadingButton variant='outline' loading={archiving} onClick={() => setAsking(true)}>
              {profile.archivedAt ? 'Restore' : 'Archive'}
            </LoadingButton>
          </div>
        }
      />

      {archiveError && (
        <p role='alert' className='text-destructive text-sm'>
          {archiveError}
        </p>
      )}
      {asking && (
        <ConfirmDialog
          title={`${profile.archivedAt ? 'Restore' : 'Archive'} "${profile.name}"?`}
          description={profile.archivedAt ? undefined : 'It will be hidden from active lists.'}
          confirmLabel={profile.archivedAt ? 'Restore' : 'Archive'}
          onConfirm={() => void toggleArchive()}
          onCancel={() => setAsking(false)}
        />
      )}

      {/* Logo + meta row */}
      <div className='flex flex-wrap gap-4 items-start'>
        <LogoUpload
          profile={profile}
          onRevision={(rev, url) =>
            setProfile((p) => (p && p !== 'error' ? { ...p, revision: rev, logoUrl: url } : p))
          }
        />
        <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm flex-1 min-w-0'>
          {profile.industry && (
            <>
              <dt className='text-muted-foreground'>Industry</dt>
              <dd>{profile.industry}</dd>
            </>
          )}
          {profile.country && (
            <>
              <dt className='text-muted-foreground'>Country</dt>
              <dd>{profile.country}</dd>
            </>
          )}
          {profile.email && (
            <>
              <dt className='text-muted-foreground'>Email</dt>
              <dd className='break-all'>{profile.email}</dd>
            </>
          )}
          {profile.whatsapp && (
            <>
              <dt className='text-muted-foreground'>WhatsApp</dt>
              <dd>{profile.whatsapp}</dd>
            </>
          )}
          <dt className='text-muted-foreground'>Manager</dt>
          <dd>
            {profile.manager ? (
              <>
                {profile.manager.user.name}
                {(profile.manager.removedAt || profile.manager.user.disabled) && (
                  <span className='ml-1.5 text-warning text-xs font-semibold'>
                    inactive — reassign
                  </span>
                )}
              </>
            ) : (
              <span className='text-muted-foreground'>—</span>
            )}
          </dd>
        </dl>
      </div>

      {/* Tabs */}
      <div className='flex gap-1 border-b' role='tablist'>
        {(['overview', 'contacts', 'history', 'sponsorship'] as Tab[]).map((t) => (
          <button
            key={t}
            type='button'
            role='tab'
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={[
              'px-3 py-2 text-sm font-medium rounded-t-md pointer-coarse:min-h-11 -mb-px border-b-2 transition-colors',
              tab === t
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            ].join(' ')}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'overview' && <OverviewTab profile={profile} />}
      {tab === 'contacts' && (
        <ContactsTab companyId={profile.id} companyArchived={!!profile.archivedAt} />
      )}
      {tab === 'history' && (
        <HistoryTab companyId={profile.id} companyArchived={!!profile.archivedAt} />
      )}
      {tab === 'sponsorship' && (
        <SponsorshipPanel
          companyId={profile.id}
          userId={userId}
          companyArchived={!!profile.archivedAt}
          events={profile.events}
          pendingPayment={pendingPayment}
          setPendingPayment={setPendingPayment}
          paymentInFlightRef={paymentInFlightRef}
          ledgerGen={ledgerGen}
          onLedgerAdvance={() => setLedgerGen((g) => g + 1)}
        />
      )}

      <CompanyFormSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          setProfile(null);
          void reload();
        }}
        editing={profile}
      />
    </main>
  );
}

// ── Overview tab ──────────────────────────────────────────────────────────

function OverviewTab({ profile }: { profile: CompanyProfile }) {
  return (
    <div className='grid gap-5 lg:grid-cols-2'>
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Billing details</h2>
        {!(
          profile.billingName ||
          profile.billingTaxId ||
          profile.billingEmail ||
          profile.billingAddress ||
          profile.billingCity ||
          profile.billingPostalCode ||
          profile.billingCountry
        ) ? (
          <p className='text-muted-foreground text-sm'>No billing details yet.</p>
        ) : (
          <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm'>
            {profile.billingName && (
              <>
                <dt className='text-muted-foreground'>Name</dt>
                <dd>{profile.billingName}</dd>
              </>
            )}
            {profile.billingTaxId && (
              <>
                <dt className='text-muted-foreground'>Tax ID</dt>
                <dd className='font-mono'>{profile.billingTaxId}</dd>
              </>
            )}
            {profile.billingEmail && (
              <>
                <dt className='text-muted-foreground'>Email</dt>
                <dd>{profile.billingEmail}</dd>
              </>
            )}
            {profile.billingAddress && (
              <>
                <dt className='text-muted-foreground'>Address</dt>
                <dd className='whitespace-pre-wrap'>{profile.billingAddress}</dd>
              </>
            )}
            {profile.billingCity && (
              <>
                <dt className='text-muted-foreground'>City</dt>
                <dd>{profile.billingCity}</dd>
              </>
            )}
            {profile.billingPostalCode && (
              <>
                <dt className='text-muted-foreground'>Pin / Postal</dt>
                <dd className='font-mono'>{profile.billingPostalCode}</dd>
              </>
            )}
            {profile.billingCountry && (
              <>
                <dt className='text-muted-foreground'>Country</dt>
                <dd>{profile.billingCountry}</dd>
              </>
            )}
          </dl>
        )}
      </section>

      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Event participation</h2>
        {profile.events.length === 0 ? (
          <p className='text-muted-foreground text-sm'>Not linked to any events yet.</p>
        ) : (
          <ul className='divide-y -mx-1'>
            {profile.events.map((link) => (
              <li
                key={link.event.id}
                className='flex items-center justify-between gap-3 px-1 py-2.5'
              >
                <div className='min-w-0'>
                  <p className='font-medium text-sm truncate'>{link.event.name}</p>
                  <p className='text-muted-foreground text-xs'>
                    {link.event.city && <span>{link.event.city} · </span>}
                    {displayEventDate(link.event.startDate)}
                    {' · '}
                    <span className='font-medium'>{roleLabels[link.role]}</span>
                  </p>
                </div>
                <div className='text-xs text-right text-muted-foreground shrink-0'>
                  {link.contacts.length} contact{link.contacts.length !== 1 ? 's' : ''}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ── Contacts tab ──────────────────────────────────────────────────────────

function ContactsTab({
  companyId,
  companyArchived
}: {
  companyId: string;
  companyArchived: boolean;
}) {
  // null = loading; Contact[] = loaded (may be empty)
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [editing, setEditing] = useState<Contact | null>(null);
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<Contact | null>(null);
  // Incremented whenever the active/archive scope changes so in-flight loadMore
  // responses that belong to the previous scope are discarded on arrival.
  const contactsScopeGen = useRef(0);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const r = await listContacts(companyId, undefined, showArchived);
        if (!cancelled) {
          setContacts(r.items);
          setNextCursor(r.nextCursor);
          setError('');
        }
      } catch {
        if (!cancelled) setError('Could not load contacts.');
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [companyId, showArchived]);

  async function reload() {
    try {
      const r = await listContacts(companyId, undefined, showArchived);
      setContacts(r.items);
      setNextCursor(r.nextCursor);
      setError('');
    } catch {
      setError('Could not load contacts.');
    }
  }

  async function loadMore() {
    if (!nextCursor) return;
    // Capture scope before the await so we can discard the response if the
    // user toggles active/archive while the request is in flight.
    const gen = contactsScopeGen.current;
    try {
      const r = await listContacts(companyId, nextCursor, showArchived);
      if (contactsScopeGen.current !== gen) return;
      setContacts((p) => [...(p ?? []), ...r.items]);
      setNextCursor(r.nextCursor);
    } catch {
      setError('Could not load more contacts. Reload the list.');
    }
  }

  async function doArchive(c: Contact) {
    setAsking(null);
    try {
      await archiveContact(companyId, c.id, c.revision, !c.archivedAt);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change status.');
    }
  }

  if (contacts === null && !error) return <Skeleton className='h-32 w-full rounded-xl' />;
  if (contacts === null)
    return (
      <section className={panelClass}>
        <p role='alert'>{error}</p>
        <Button variant='outline' onClick={() => void reload()}>
          Retry
        </Button>
      </section>
    );

  return (
    <section className={panelClass + ' space-y-4'}>
      <div className='flex items-center justify-between gap-2'>
        <h2 className='text-base font-semibold'>Contacts</h2>
        <div className='flex items-center gap-3'>
          <label className='flex items-center gap-1.5 text-sm text-muted-foreground cursor-pointer select-none pointer-coarse:min-h-11'>
            <input
              type='checkbox'
              checked={showArchived}
              onChange={(e) => {
                contactsScopeGen.current += 1;
                setContacts(null);
                setShowArchived(e.target.checked);
              }}
              className='rounded'
            />
            Show archived
          </label>
          {!companyArchived && !showArchived && (
            <Button
              onClick={() => {
                setEditing(null);
                setAdding(true);
              }}
            >
              <Icons.add aria-hidden />
              Add contact
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}{' '}
          <Button variant='ghost' onClick={() => void reload()}>
            Reload contacts
          </Button>
        </p>
      )}
      {asking && (
        <ConfirmDialog
          title={`${asking.archivedAt ? 'Restore' : 'Archive'} "${asking.name}"?`}
          confirmLabel={asking.archivedAt ? 'Restore' : 'Archive'}
          onConfirm={() => void doArchive(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
      {(adding || editing) && (
        <ContactForm
          key={editing?.id ?? 'new'}
          companyId={companyId}
          contact={editing ?? undefined}
          onDone={() => {
            setAdding(false);
            setEditing(null);
            void reload();
          }}
          onCancel={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      )}

      {contacts.length === 0 ? (
        <p className='text-muted-foreground text-sm py-4 text-center border border-dashed rounded-lg'>
          {showArchived ? 'No archived contacts.' : 'No active contacts yet.'}
        </p>
      ) : (
        <ul className='divide-y'>
          {contacts.map((c) => (
            <li key={c.id} className='flex items-start justify-between gap-3 py-3'>
              <div className='min-w-0'>
                <p className='font-medium text-sm'>{c.name}</p>
                {c.title && <p className='text-muted-foreground text-xs'>{c.title}</p>}
                <div className='flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-xs text-muted-foreground'>
                  {c.email && <span>{c.email}</span>}
                  {c.whatsapp && <span>{c.whatsapp}</span>}
                </div>
              </div>
              <div className='flex items-center gap-1 shrink-0'>
                {!companyArchived && !c.archivedAt && (
                  <Button
                    size='icon'
                    variant='ghost'
                    aria-label={`Edit ${c.name}`}
                    onClick={() => {
                      setAdding(false);
                      setEditing(c);
                    }}
                  >
                    <Icons.edit aria-hidden />
                  </Button>
                )}
                {!companyArchived && (
                  <Button
                    size='icon'
                    variant='ghost'
                    aria-label={c.archivedAt ? `Restore ${c.name}` : `Archive ${c.name}`}
                    onClick={() => setAsking(c)}
                  >
                    {c.archivedAt ? <Icons.refresh aria-hidden /> : <Icons.trash aria-hidden />}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {nextCursor && (
        <Button variant='outline' onClick={() => void loadMore()}>
          Load more
        </Button>
      )}
    </section>
  );
}

function ContactForm({
  companyId,
  contact,
  onDone,
  onCancel
}: {
  companyId: string;
  contact?: Contact;
  onDone: () => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      companyId,
      name: data.get('name') ?? '',
      title: data.get('title') ?? '',
      email: data.get('email') ?? '',
      whatsapp: data.get('whatsapp') ?? '',
      whatsappCountry: data.get('whatsappCountry') ?? ''
    };
    if (contact) {
      body.contactId = contact.id;
      body.revision = contact.revision;
    }
    setBusy(true);
    setError('');
    try {
      await saveContact(body);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className='rounded-lg border bg-muted/30 p-3 space-y-3'>
      <h3 className='text-sm font-semibold'>{contact ? 'Edit contact' : 'New contact'}</h3>
      <div className='grid grid-cols-2 gap-2'>
        <div className='col-span-2 space-y-1'>
          <label htmlFor={uid + '-name'} className='block text-sm font-medium'>
            Name *
          </label>
          <Input
            id={uid + '-name'}
            name='name'
            defaultValue={contact?.name ?? ''}
            required
            maxLength={160}
            autoFocus
          />
        </div>
        <div className='space-y-1'>
          <label htmlFor={uid + '-title'} className='block text-sm font-medium'>
            Title
          </label>
          <Input
            id={uid + '-title'}
            name='title'
            defaultValue={contact?.title ?? ''}
            maxLength={120}
          />
        </div>
        <div className='space-y-1'>
          <label htmlFor={uid + '-email'} className='block text-sm font-medium'>
            Email
          </label>
          <Input
            id={uid + '-email'}
            name='email'
            type='email'
            defaultValue={contact?.email ?? ''}
          />
        </div>
        <div className='col-span-2'>
          <WhatsAppField defaultValue={contact?.whatsapp} disabled={busy} />
        </div>
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      <div className='flex gap-2'>
        <LoadingButton type='submit' loading={busy}>
          Save
        </LoadingButton>
        <Button type='button' variant='outline' onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ── History tab ───────────────────────────────────────────────────────────

function HistoryTab({
  companyId,
  companyArchived
}: {
  companyId: string;
  companyArchived: boolean;
}) {
  // null = loading
  const [items, setItems] = useState<Interaction[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [logOpen, setLogOpen] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsCursor, setContactsCursor] = useState<string | undefined>();
  const [contactsLoading, setContactsLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [contactsError, setContactsError] = useState('');

  useEffect(() => {
    let cancelled = false;
    listInteractions(companyId)
      .then((result) => {
        if (!cancelled) {
          setItems(result.items);
          setNextCursor(result.nextCursor);
        }
      })
      .catch(() => {
        if (!cancelled) setHistoryError('Could not load history.');
      });
    listContacts(companyId)
      .then((result) => {
        if (!cancelled) {
          setContacts(result.items);
          setContactsCursor(result.nextCursor);
        }
      })
      .catch(() => {
        if (!cancelled) setContactsError('Could not load contacts for interactions.');
      });
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  async function loadMore(cursor: string) {
    try {
      const r = await listInteractions(companyId, cursor);
      setItems((p) => [...(p ?? []), ...r.items]);
      setNextCursor(r.nextCursor);
    } catch {
      setHistoryError('Could not load more history. Reload the list.');
    }
  }

  async function reload() {
    try {
      const r = await listInteractions(companyId);
      setItems(r.items);
      setNextCursor(r.nextCursor);
      setHistoryError('');
    } catch {
      setHistoryError('Could not load history.');
    }
  }

  async function reloadContacts() {
    try {
      const r = await listContacts(companyId);
      setContacts(r.items);
      setContactsCursor(r.nextCursor);
      setContactsError('');
    } catch {
      setContactsError('Could not load contacts for interactions.');
    }
  }

  async function loadMoreContacts() {
    if (!contactsCursor || contactsLoading) return;
    setContactsLoading(true);
    try {
      const r = await listContacts(companyId, contactsCursor);
      setContacts((previous) => [...previous, ...r.items]);
      setContactsCursor(r.nextCursor);
      setContactsError('');
    } catch {
      setContactsError('Could not load more contacts. Reload contacts.');
    } finally {
      setContactsLoading(false);
    }
  }

  if (items === null && !historyError) return <Skeleton className='h-32 w-full rounded-xl' />;
  if (items === null)
    return (
      <section className={panelClass}>
        <p role='alert'>{historyError}</p>
        <Button variant='outline' onClick={() => void reload()}>
          Retry
        </Button>
      </section>
    );

  return (
    <section className={panelClass + ' space-y-4'}>
      <div className='flex items-center justify-between'>
        <h2 className='text-base font-semibold'>History</h2>
        {!companyArchived && (
          <Button onClick={() => setLogOpen(true)}>
            <Icons.add aria-hidden />
            Log interaction
          </Button>
        )}
      </div>

      {historyError && (
        <p role='alert' className='text-destructive text-sm'>
          {historyError}{' '}
          <Button variant='ghost' onClick={() => void reload()}>
            Reload history
          </Button>
        </p>
      )}
      {contactsError && (
        <p role='alert' className='text-destructive text-sm'>
          {contactsError}{' '}
          <Button variant='ghost' onClick={() => void reloadContacts()}>
            Retry contacts
          </Button>
        </p>
      )}

      {logOpen && (
        <LogInteractionForm
          companyId={companyId}
          contacts={contacts}
          contactsCursor={contactsCursor}
          contactsLoading={contactsLoading}
          onLoadMoreContacts={() => void loadMoreContacts()}
          onDone={() => {
            setLogOpen(false);
            void reload();
          }}
          onCancel={() => setLogOpen(false)}
        />
      )}

      {items.length === 0 ? (
        <p className='text-muted-foreground text-sm py-4 text-center border border-dashed rounded-lg'>
          No interactions yet.
        </p>
      ) : (
        <ol className='relative space-y-0 border-l border-border ml-2'>
          {items.map((item) => (
            <li key={item.id} className='pl-5 pb-5 relative'>
              <span className='absolute -left-1.5 top-1 size-3 rounded-full border-2 border-background bg-muted-foreground' />
              <p className='text-xs text-muted-foreground mb-0.5'>
                <span className='font-semibold text-foreground'>{channelLabels[item.channel]}</span>
                {' · '}
                {item.authorName}
                {' · '}
                {formatIsoDate(item.occurredAt)}
              </p>
              <p className='text-sm whitespace-pre-wrap'>{item.summary}</p>
            </li>
          ))}
        </ol>
      )}

      {nextCursor && (
        <Button variant='outline' onClick={() => void loadMore(nextCursor)}>
          Load more
        </Button>
      )}
    </section>
  );
}

function LogInteractionForm({
  companyId,
  contacts,
  contactsCursor,
  contactsLoading,
  onLoadMoreContacts,
  onDone,
  onCancel
}: {
  companyId: string;
  contacts: Contact[];
  contactsCursor?: string;
  contactsLoading: boolean;
  onLoadMoreContacts: () => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      companyId,
      channel: data.get('channel') ?? 'NOTE',
      summary: data.get('summary') ?? ''
    };
    const contactId = data.get('contactId') as string | null;
    if (contactId) body.contactId = contactId;
    // Whatever is left blank means now. With both blank, the server stamps the time.
    if (date || time) {
      const clock = time || new Date().toTimeString().slice(0, 5);
      body.occurredAt = new Date(`${date || today()}T${clock}`).toISOString();
    }
    setBusy(true);
    setError('');
    try {
      await logInteraction(body);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log interaction.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className='rounded-lg border bg-muted/30 p-3 space-y-3'>
      <h3 className='text-sm font-semibold'>Log interaction</h3>
      <div className='grid gap-2 sm:grid-cols-2'>
        <div className='space-y-1'>
          <label htmlFor={uid + '-ch'} className='block text-sm font-medium'>
            Channel
          </label>
          <Select
            id={uid + '-ch'}
            name='channel'
            defaultValue='NOTE'
            options={Object.entries(channelLabels).map(([value, label]) => ({ value, label }))}
          />
        </div>
        {(contacts.length > 0 || contactsCursor) && (
          <div className='space-y-1'>
            <label htmlFor={uid + '-ct'} className='block text-sm font-medium'>
              Contact
            </label>
            <Select
              id={uid + '-ct'}
              name='contactId'
              defaultValue=''
              options={[
                { value: '', label: 'Any contact' },
                ...contacts.map((c) => ({ value: c.id, label: c.name }))
              ]}
            />
            {contactsCursor && (
              <Button
                type='button'
                variant='ghost'
                disabled={contactsLoading}
                onClick={onLoadMoreContacts}
              >
                Load more contacts
              </Button>
            )}
          </div>
        )}
        <Field label='Date'>
          <DatePicker value={date} onValueChange={setDate} />
        </Field>
        <Field label='Time'>
          <Input type='time' value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <p className='text-muted-foreground sm:col-span-2 text-xs'>
          A blank date or time means now.
        </p>
        <div className='sm:col-span-2 space-y-1'>
          <label htmlFor={uid + '-sum'} className='block text-sm font-medium'>
            Summary *
          </label>
          <textarea
            id={uid + '-sum'}
            name='summary'
            required
            maxLength={4000}
            rows={3}
            className={textareaClass}
          />
        </div>
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      <div className='flex gap-2'>
        <LoadingButton type='submit' loading={busy}>
          Save
        </LoadingButton>
        <Button type='button' variant='outline' onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ── Logo upload ────────────────────────────────────────────────────────────

function LogoUpload({
  profile,
  onRevision
}: {
  profile: CompanyProfile;
  onRevision: (rev: number, url: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [askRemove, setAskRemove] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const r = await uploadLogo(profile.id, profile.revision, file);
      onRevision(r.revision, r.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeLogo() {
    if (!profile.logoUrl) return;
    setBusy(true);
    setError('');
    try {
      const r = await uploadLogo(profile.id, profile.revision, null);
      onRevision(r.revision, r.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove logo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className='space-y-1.5'>
      {askRemove && (
        <ConfirmDialog
          title='Remove logo?'
          description='The stored logo will be permanently deleted.'
          confirmLabel='Remove logo'
          onConfirm={() => {
            setAskRemove(false);
            void removeLogo();
          }}
          onCancel={() => setAskRemove(false)}
        />
      )}
      <div className='relative size-20 rounded-xl border bg-muted flex items-center justify-center overflow-hidden'>
        {busy ? (
          <Icons.spinner aria-hidden className='animate-spin size-5 text-muted-foreground' />
        ) : profile.logoUrl ? (
          <Image
            unoptimized
            src={profile.logoUrl}
            alt='Company logo'
            width={80}
            height={80}
            className='size-full object-contain p-1'
          />
        ) : (
          <Icons.building aria-hidden className='size-8 text-muted-foreground' />
        )}
      </div>
      {error && <p className='text-xs text-destructive'>{error}</p>}
      {!profile.archivedAt && (
        <div className='flex gap-1.5 flex-wrap'>
          <label
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'focus-within:border-ring focus-within:ring-ring/50 cursor-pointer focus-within:ring-3'
            )}
          >
            {profile.logoUrl ? 'Replace logo' : 'Upload logo'}
            <input
              ref={fileRef}
              type='file'
              accept='image/jpeg,image/png,image/webp'
              className='sr-only'
              onChange={handleFile}
              disabled={busy}
            />
          </label>
          {profile.logoUrl && (
            <Button
              type='button'
              variant='ghost'
              onClick={() => setAskRemove(true)}
              disabled={busy}
            >
              Remove
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** Displays a YYYY-MM-DD event date using the shared calendar helper. */
function displayEventDate(iso: string | null) {
  if (!iso) return 'TBD';
  try {
    return formatCalDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}

function ProfileSkeleton() {
  return (
    <main className='space-y-5 p-4 md:p-6'>
      <Skeleton className='h-4 w-24' />
      <Skeleton className='h-9 w-64' />
      <div className='flex gap-4'>
        <Skeleton className='size-20 rounded-xl' />
        <div className='flex-1 space-y-2'>
          <Skeleton className='h-4 w-48' />
          <Skeleton className='h-4 w-32' />
        </div>
      </div>
      <Skeleton className='h-10 w-full' />
      <Skeleton className='h-64 w-full rounded-xl' />
    </main>
  );
}

/** Formats a full ISO timestamp (interactions) for display. */
function formatIsoDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('en', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return iso;
  }
}
