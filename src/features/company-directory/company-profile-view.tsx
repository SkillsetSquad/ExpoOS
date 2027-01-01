'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LoadingButton } from '@/components/ui/loading-button';
import { archiveCompany, getCompanyProfile } from './api';
import { CompanyFormSheet } from './company-form-sheet';
import { ContactsTab } from './contacts-tab';
import { HistoryTab } from './history-tab';
import { LogoUpload } from './logo-upload';
import { OverviewTab } from './overview-tab';
import { SponsorshipPanel, type PendingPayment } from './sponsorship-panel';
import type { CompanyProfile } from './types';

type Tab = 'overview' | 'contacts' | 'history' | 'sponsorship';

export function CompanyProfileView({
  initialProfile,
  userId
}: {
  initialProfile: CompanyProfile;
  userId: string;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const companyId = initialProfile.id;
  const [tab, setTab] = useState<Tab>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [actionError, setActionError] = useState('');
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(null);
  const paymentInFlightRef = useRef(false);
  // Shared ledger generation: incremented each time a payment is confirmed so the
  // sponsorship panel knows to refresh even if it was mounted before the transaction.
  const [ledgerGen, setLedgerGen] = useState(0);

  const reload = useCallback(
    async (cancelled?: { current: boolean }) => {
      try {
        const next = await getCompanyProfile(companyId);
        // Revisions only rise, so an answer older than what is shown is out of date.
        if (!cancelled?.current)
          setProfile((shown) => (shown.revision > next.revision ? shown : next));
        return true;
      } catch {
        // A failed refresh keeps the loaded page, and the drafts open on it.
        return false;
      }
    },
    [companyId]
  );

  // The server rendered this page, but Back can show an older copy of it.
  useEffect(() => {
    const c = { current: false };
    queueMicrotask(() => {
      if (!c.current) void reload(c);
    });
    return () => {
      c.current = true;
    };
  }, [reload]);

  async function refresh() {
    if (!(await reload())) setActionError('Saved, but the page could not refresh. Reload it.');
  }

  async function toggleArchive() {
    setAsking(false);
    setActionError('');
    setArchiving(true);
    try {
      await archiveCompany(profile.id, profile.revision, !profile.archivedAt);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not change status.');
      // Usually someone else changed it: fetch the current revision before another try.
      await reload();
    } finally {
      setArchiving(false);
    }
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

      {actionError && (
        <p role='alert' className='text-destructive text-sm'>
          {actionError}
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
          onFailed={() => void reload()}
          onRevision={(rev, url) =>
            setProfile((shown) => ({ ...shown, revision: rev, logoUrl: url }))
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
        onClose={() => {
          setEditOpen(false);
          // The edit may have been abandoned because someone else saved first.
          void reload();
        }}
        onSaved={() => {
          setEditOpen(false);
          void refresh();
        }}
        editing={profile}
      />
    </main>
  );
}
