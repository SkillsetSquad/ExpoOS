'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { controlClass } from '@/components/ui/picker-styles';
import { Select } from '@/components/ui/select';
import { TabBar } from '@/components/ui/tab-bar';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { CompanyLogo } from '@/features/companies/components/company-logo';
import {
  channelLabels,
  channelOptions,
  roleOptions,
  type CompanyRole,
  type InteractionChannel
} from '@/features/companies/components/types';
import { usePagedList } from '@/features/companies/components/use-paged-list';
import { getCompanyProfile } from '@/features/company-directory/api';
import { CompanyFormSheet } from '@/features/company-directory/company-form-sheet';
import type { CompanyProfile } from '@/features/company-directory/types';
import { CompanySponsorship } from '@/features/sponsorship/components';
import { dashboard } from '@/features/workspace/model';
import { cn } from '@/lib/utils';
import {
  fetchEventCompanyActivity,
  fetchEventCompanyDetail,
  linkEventCompany,
  logEventInteraction
} from '../api';
import type { EventCompanyDetail as DetailData } from '../types';
import { RoleBadge } from './role-badge';
import { EventContactAssignment } from './event-contact-assignment';

// Loaded when its tab is first opened.
const DeliverablesBoard = dynamic(() =>
  import('@/features/deliverables/board').then((m) => m.DeliverablesBoard)
);

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

interface ContentProps {
  eventId: string;
  companyId: string;
  isManager: boolean;
  allowProfileEdit?: boolean;
  onRoleChange: (companyId: string, role: CompanyRole, revision: number) => void;
  // companyId and the saved occurredAt are forwarded so the parent can
  // update only the affected row's timestamp in place.
  onInteractionSaved: (companyId: string, occurredAt: string) => void;
}

/**
 * Keyed by companyId from the parent so all state resets automatically when
 * the user opens a different company — no synchronous setState in effects.
 */
function CompanyDetailContent({
  eventId,
  companyId,
  isManager,
  allowProfileEdit,
  onRoleChange,
  onInteractionSaved
}: ContentProps) {
  // detailLoading starts true; it is set to false only after the first await.
  const [tab, setTab] = useState<'overview' | 'deliverables'>('overview');
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailData | null>(null);
  const fetchActivity = useCallback(
    (after?: string) => fetchEventCompanyActivity(eventId, companyId, after),
    [eventId, companyId]
  );
  const activity = usePagedList(fetchActivity);

  const [channel, setChannel] = useState<InteractionChannel>('NOTE');
  const [summary, setSummary] = useState('');
  const [contactId, setContactId] = useState('');
  const [logging, setLogging] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const [editing, setEditing] = useState<CompanyProfile>();
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  async function editProfile() {
    setProfileError('');
    setProfileBusy(true);
    try {
      setEditing(await getCompanyProfile(companyId));
    } catch {
      setProfileError('Could not load company for editing.');
    } finally {
      setProfileBusy(false);
    }
  }
  async function refreshProfile() {
    setEditing(undefined);
    setProfileBusy(true);
    try {
      const updated = await fetchEventCompanyDetail(eventId, companyId);
      setDetail((current) => current && { ...current, company: updated.company });
    } catch {
      setProfileError('Company saved. Reopen the sponsor to see the changes.');
    } finally {
      setProfileBusy(false);
    }
  }
  const [roleError, setRoleError] = useState<string | null>(null);
  const [contactAssignError, setContactAssignError] = useState<string | null>(null);

  const [savingRole, setSavingRole] = useState(false);

  // All setState calls happen after the first await — no synchronous setState in effect.
  useEffect(() => {
    let cancelled = false;
    fetchEventCompanyDetail(eventId, companyId)
      .then((loaded) => {
        if (cancelled) return;
        setDetail(loaded);
        setDetailLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetailError(err instanceof Error ? err.message : 'Failed to load company');
        setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, companyId]);

  /** Fetches the link again and keeps the log form's contact in step with it. */
  async function refreshDetail() {
    const updated = await fetchEventCompanyDetail(eventId, companyId);
    setDetail(updated);
    // Clear the selected log-interaction contact if it is no longer assigned.
    setContactId((prev) => (updated.contacts.some((c) => c.id === prev) ? prev : ''));
    return updated;
  }

  async function changeRole(role: CompanyRole) {
    if (!detail) return;
    setRoleError(null);
    setSavingRole(true);
    try {
      const link = await linkEventCompany(eventId, companyId, role, detail.revision);
      setDetail((d) => (d ? { ...d, role: link.role, revision: link.revision } : d));
      onRoleChange(companyId, link.role, link.revision);
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : 'Failed to update role.');
      // Someone else may have changed the link: get its current revision before another try.
      try {
        const updated = await refreshDetail();
        onRoleChange(companyId, updated.role, updated.revision);
      } catch {
        // The first error is already on screen.
      }
    } finally {
      setSavingRole(false);
    }
  }

  async function handleLogInteraction(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim()) return;
    setLogging(true);
    setLogError(null);
    try {
      const entry = await logEventInteraction(eventId, {
        companyId,
        channel,
        summary: summary.trim(),
        contactId: contactId || undefined
      });
      activity.prepend({
        id: entry.id,
        eventId,
        contactId: contactId || null,
        channel,
        summary: summary.trim(),
        occurredAt: entry.occurredAt,
        createdAt: entry.occurredAt,
        authorName: entry.authorName
      });
      // Pass companyId and the saved occurredAt so the parent can update
      // only the affected row's timestamp in place, without refetching page 1
      // or discarding the loaded cursor.
      onInteractionSaved(companyId, entry.occurredAt);
      setSummary('');
      setContactId('');
      setChannel('NOTE');
    } catch (err) {
      setLogError(err instanceof Error ? err.message : 'Failed to log interaction');
    } finally {
      setLogging(false);
    }
  }

  if (detailLoading || (activity.items === null && !activity.error)) {
    return (
      <div className='flex h-40 items-center justify-center'>
        <Icons.spinner
          aria-label='Loading company'
          className='text-muted-foreground size-6 animate-spin'
        />
      </div>
    );
  }

  if (detailError || !detail || !activity.items) {
    return (
      <p role='alert' className='text-destructive p-4 text-sm'>
        {detailError || activity.error || 'Company not found.'}
      </p>
    );
  }

  const isArchived = !!detail.company.archivedAt;

  return (
    <>
      <SheetHeader>
        <div className='flex items-start gap-3'>
          <CompanyLogo url={detail.company.logoUrl} size='sheet' />
          <div className='min-w-0 flex-1'>
            <SheetTitle className='truncate text-xl font-bold'>{detail.company.name}</SheetTitle>
            <SheetDescription className='mt-0.5 flex flex-wrap items-center gap-2'>
              <RoleBadge role={detail.role} />
              {isArchived && <span className='text-muted-foreground text-xs'>Archived</span>}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      {/* Lines the tabs and panels up with the header's padding. */}
      <div className='px-3 pb-4'>
        <TabBar tabs={['overview', 'deliverables'] as const} value={tab} onChange={setTab} />

        {tab === 'deliverables' ? (
          <div className='mt-4 px-1'>
            <DeliverablesBoard eventId={eventId} companyId={companyId} />
          </div>
        ) : (
          <div className='mt-4 space-y-5 px-1'>
            {/* Company meta */}
            <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm'>
              {detail.company.website && (
                <>
                  <dt className='text-muted-foreground'>Website</dt>
                  <dd>
                    <a
                      href={detail.company.website}
                      target='_blank'
                      rel='noopener noreferrer'
                      className='text-primary hover:underline'
                    >
                      {detail.company.website.replace(/^https?:\/\//, '')}
                    </a>
                  </dd>
                </>
              )}
              {detail.company.industry && (
                <>
                  <dt className='text-muted-foreground'>Industry</dt>
                  <dd>{detail.company.industry}</dd>
                </>
              )}
              {detail.company.country && (
                <>
                  <dt className='text-muted-foreground'>Country</dt>
                  <dd>{detail.company.country}</dd>
                </>
              )}
            </dl>

            {/* Full-profile link — managers only */}
            {isManager && (
              <div className='flex flex-wrap items-center gap-3'>
                {allowProfileEdit && !isArchived && (
                  <>
                    <Button
                      variant='secondary'
                      disabled={profileBusy}
                      onClick={() => void editProfile()}
                    >
                      Edit Company
                    </Button>
                    {profileError && (
                      <p role='alert' className='text-destructive text-sm'>
                        {profileError}
                      </p>
                    )}
                    <CompanyFormSheet
                      open={!!editing}
                      editing={editing}
                      onClose={() => setEditing(undefined)}
                      onSaved={() => void refreshProfile()}
                    />
                  </>
                )}
                <Link
                  href={`${dashboard}/companies/${detail.company.id}`}
                  className='text-primary text-sm hover:underline'
                >
                  View full profile →
                </Link>
              </div>
            )}

            {/* Role selector — hidden for archived companies */}
            {!isArchived && (
              <div className='space-y-1.5'>
                <label htmlFor='detail-role' className='block text-sm font-semibold'>
                  Role at this event
                </label>
                <Select
                  id='detail-role'
                  value={detail.role}
                  disabled={savingRole}
                  onValueChange={(next) => void changeRole(next as CompanyRole)}
                  options={
                    // Sales reps (non-managers) holding SPONSOR or BOTH cannot switch to EXHIBITOR
                    // because that would strip the sponsorship. Filter that option out for them.
                    !isManager && (detail.role === 'SPONSOR' || detail.role === 'BOTH')
                      ? roleOptions.filter((o) => o.value !== 'EXHIBITOR')
                      : roleOptions
                  }
                />
                {roleError && (
                  <p role='alert' className='text-destructive text-xs'>
                    {roleError}
                  </p>
                )}
              </div>
            )}

            {/* Contacts */}
            <section aria-labelledby='contacts-heading'>
              <h2 id='contacts-heading' className='mb-2 text-sm font-semibold'>
                Contacts ({detail.contacts.length})
              </h2>
              {detail.contacts.length === 0 ? (
                <p className='text-muted-foreground text-sm'>
                  No contacts assigned to this event yet.
                </p>
              ) : (
                <ul className='space-y-2'>
                  {detail.contacts.map((c) => (
                    <li key={c.id} className='bg-muted rounded-lg px-3 py-2 text-sm'>
                      <span className='font-medium'>{c.name}</span>
                      {c.title && <span className='text-muted-foreground'> · {c.title}</span>}
                      {c.email && (
                        <div className='text-muted-foreground'>
                          <a href={`mailto:${c.email}`} className='hover:underline'>
                            {c.email}
                          </a>
                        </div>
                      )}
                      {c.whatsapp && (
                        <div className='text-muted-foreground text-xs'>{c.whatsapp}</div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {isManager && !isArchived && (
                <>
                  {contactAssignError && (
                    <p role='alert' className='text-destructive mt-2 text-xs'>
                      {contactAssignError}
                    </p>
                  )}
                  <div className='mt-3'>
                    <EventContactAssignment
                      eventId={eventId}
                      companyId={companyId}
                      revision={detail.revision}
                      assignedContactIds={detail.contacts.map((c) => c.id)}
                      onSaved={async () => {
                        setContactAssignError(null);
                        try {
                          await refreshDetail();
                        } catch (err) {
                          setContactAssignError(
                            err instanceof Error
                              ? err.message
                              : 'Contacts saved but failed to reload detail.'
                          );
                        }
                      }}
                    />
                  </div>
                </>
              )}
            </section>

            <CompanySponsorship
              archived={isArchived}
              eventId={eventId}
              companyId={companyId}
              isManager={isManager}
            />
            {/* Log interaction — hidden for archived companies */}
            {!isArchived && (
              <section aria-labelledby='log-heading'>
                <h2 id='log-heading' className='mb-2 text-sm font-semibold'>
                  Log interaction
                </h2>
                <form onSubmit={(e) => void handleLogInteraction(e)} className='space-y-3'>
                  <div className='flex gap-2'>
                    <div className='flex-1'>
                      <label htmlFor='log-channel' className='sr-only'>
                        Channel
                      </label>
                      <Select
                        id='log-channel'
                        value={channel}
                        onValueChange={(v) => setChannel(v as InteractionChannel)}
                        options={channelOptions}
                        disabled={logging}
                      />
                    </div>
                    {detail.contacts.length > 0 && (
                      <div className='flex-1'>
                        <label htmlFor='log-contact' className='sr-only'>
                          Contact
                        </label>
                        <Select
                          id='log-contact'
                          value={contactId}
                          onValueChange={setContactId}
                          options={[
                            { value: '', label: 'No contact' },
                            ...detail.contacts.map((c) => ({ value: c.id, label: c.name }))
                          ]}
                          disabled={logging}
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <label htmlFor='log-summary' className='sr-only'>
                      Summary
                    </label>
                    <textarea
                      id='log-summary'
                      rows={3}
                      placeholder='What happened?'
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      required
                      disabled={logging}
                      className={cn(
                        controlClass,
                        'placeholder:text-muted-foreground h-auto py-1.5 pointer-coarse:h-auto'
                      )}
                    />
                  </div>
                  {logError && (
                    <p role='alert' className='text-destructive text-xs'>
                      {logError}
                    </p>
                  )}
                  <Button type='submit' disabled={logging || !summary.trim()}>
                    {logging && (
                      <Icons.spinner aria-hidden className='mr-1.5 size-3.5 animate-spin' />
                    )}
                    {logging ? 'Saving…' : 'Save interaction'}
                  </Button>
                </form>
              </section>
            )}

            {/* Activity */}
            <section aria-labelledby='activity-heading'>
              <h2 id='activity-heading' className='mb-2 text-sm font-semibold'>
                Activity
              </h2>
              {activity.items.length === 0 ? (
                <p className='text-muted-foreground text-sm'>No activity recorded yet.</p>
              ) : (
                <ol className='space-y-2'>
                  {activity.items.map((item) => (
                    <li key={item.id} className='bg-muted rounded-lg px-3 py-2 text-sm'>
                      <div className='flex items-center justify-between gap-2'>
                        <span className='font-medium'>{channelLabels[item.channel]}</span>
                        <time
                          dateTime={item.occurredAt}
                          className='text-muted-foreground shrink-0 text-xs'
                        >
                          {formatDate(item.occurredAt)}
                        </time>
                      </div>
                      <p className='mt-0.5'>{item.summary}</p>
                      <p className='text-muted-foreground mt-0.5 text-xs'>
                        {item.authorName} · {formatDateTime(item.createdAt)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
              {/* A failed "load more" keeps the rows and the cursor, and offers to try again. */}
              {activity.error && (
                <p role='alert' className='text-destructive mt-2 text-xs'>
                  {activity.error}{' '}
                  <Button type='button' variant='ghost' onClick={() => void activity.loadMore()}>
                    Retry
                  </Button>
                </p>
              )}
              {activity.nextCursor && !activity.error && (
                <Button
                  variant='ghost'
                  className='mt-2 w-full'
                  disabled={activity.loadingMore}
                  onClick={() => void activity.loadMore()}
                >
                  {activity.loadingMore ? 'Loading…' : 'Load more'}
                </Button>
              )}
            </section>
          </div>
        )}
      </div>
    </>
  );
}

interface SheetProps {
  eventId: string;
  companyId: string | null;
  lastCompanyId: string | null;
  isManager: boolean;
  allowProfileEdit?: boolean;
  onClose: () => void;
  onRoleChange: (companyId: string, role: CompanyRole, revision: number) => void;
  onInteractionSaved: (companyId: string, occurredAt: string) => void;
}

/**
 * Sheet wrapper. The inner CompanyDetailContent is keyed by companyId so its
 * state resets automatically when a different company is opened, without any
 * synchronous setState call in an effect.
 */
export function EventCompanyDetail({
  eventId,
  companyId,
  lastCompanyId,
  isManager,
  allowProfileEdit,
  onClose,
  onRoleChange,
  onInteractionSaved
}: SheetProps) {
  // Keep the last companyId rendered so the sheet content stays visible
  // while the exit animation plays.
  const renderedId = companyId ?? lastCompanyId;

  return (
    <Sheet open={companyId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className='overflow-y-auto sm:max-w-lg'>
        {renderedId && (
          <CompanyDetailContent
            key={renderedId}
            eventId={eventId}
            companyId={renderedId}
            isManager={isManager}
            allowProfileEdit={allowProfileEdit}
            onRoleChange={onRoleChange}
            onInteractionSaved={onInteractionSaved}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
