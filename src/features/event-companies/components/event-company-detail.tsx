'use client';
import { CompanyFormSheet } from '@/features/company-directory/company-form-sheet';
import { getCompanyProfile } from '@/features/company-directory/api';
import type { CompanyProfile } from '@/features/company-directory/types';

import { CompanySponsorship } from '@/features/sponsorship/components';

import { useEffect, useState } from 'react';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { controlClass } from '@/components/ui/picker-styles';
import { Select } from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { dashboard } from '@/features/workspace/model';
import { cn } from '@/lib/utils';
import {
  fetchEventCompanyActivity,
  fetchEventCompanyDetail,
  linkEventCompany,
  logEventInteraction
} from '../api';
import type {
  CompanyInteraction,
  CompanyRole,
  EventCompanyDetail as DetailData,
  InteractionChannel
} from '../types';
import { channelLabel, channelOptions } from './channel-badge';
import { RoleBadge, roleOptions } from './role-badge';
import { EventContactAssignment } from './event-contact-assignment';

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
  // #8 — companyId and the saved occurredAt are forwarded so the parent can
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
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [activity, setActivity] = useState<CompanyInteraction[]>([]);
  const [activityCursor, setActivityCursor] = useState<string | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);

  const [channel, setChannel] = useState<InteractionChannel>('NOTE');
  const [summary, setSummary] = useState('');
  const [contactId, setContactId] = useState('');
  const [logging, setLogging] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  // #7 — separate error for load-more so existing rows/cursor are preserved.
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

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

  // All setState calls happen after the first await — no synchronous setState in effect.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [det, act] = await Promise.all([
          fetchEventCompanyDetail(eventId, companyId),
          fetchEventCompanyActivity(eventId, companyId)
        ]);
        if (!cancelled) {
          setDetail(det);
          setActivity(act.items);
          setActivityCursor(act.nextCursor);
          setDetailLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setDetailError(err instanceof Error ? err.message : 'Failed to load company');
          setDetailLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [eventId, companyId]);

  async function loadMoreActivity() {
    if (!activityCursor) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await fetchEventCompanyActivity(eventId, companyId, activityCursor);
      setActivity((prev) => [...prev, ...page.items]);
      setActivityCursor(page.nextCursor);
    } catch (err) {
      // #7 — keep existing items and cursor intact; show a retry affordance.
      setLoadMoreError(err instanceof Error ? err.message : 'Failed to load more activity.');
    } finally {
      setLoadingMore(false);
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
      const newItem: CompanyInteraction = {
        id: entry.id,
        eventId,
        contactId: contactId || null,
        channel,
        summary: summary.trim(),
        occurredAt: entry.occurredAt,
        createdAt: entry.occurredAt,
        authorName: entry.authorName
      };
      setActivity((prev) => [newItem, ...prev]);
      // #8 — pass companyId and the saved occurredAt so the parent can update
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

  if (detailLoading) {
    return (
      <div className='flex h-40 items-center justify-center'>
        <Icons.spinner
          aria-label='Loading company'
          className='text-muted-foreground size-6 animate-spin'
        />
      </div>
    );
  }

  if (detailError || !detail) {
    return (
      <p role='alert' className='text-destructive p-4 text-sm'>
        {detailError ?? 'Company not found.'}
      </p>
    );
  }

  const isArchived = !!detail.company.archivedAt;

  return (
    <>
      <SheetHeader>
        <div className='flex items-start gap-3'>
          {detail.company.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={detail.company.logoUrl}
              alt=''
              aria-hidden
              className='size-10 rounded-md object-contain'
            />
          ) : (
            <span
              aria-hidden
              className='bg-muted flex size-10 shrink-0 items-center justify-center rounded-md'
            >
              <Icons.building className='text-muted-foreground size-5' />
            </span>
          )}
          <div className='min-w-0 flex-1'>
            <SheetTitle className='truncate text-xl font-bold'>{detail.company.name}</SheetTitle>
            <SheetDescription className='mt-0.5 flex flex-wrap items-center gap-2'>
              <RoleBadge role={detail.role} />
              {isArchived && <span className='text-muted-foreground text-xs'>Archived</span>}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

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
            <a
              href={`${dashboard}/companies/${detail.company.id}`}
              className='text-primary text-sm hover:underline'
            >
              View full profile →
            </a>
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
              onValueChange={async (next) => {
                const role = next as CompanyRole;
                setRoleError(null);
                try {
                  const link = await linkEventCompany(
                    eventId,
                    detail.company.id,
                    role,
                    detail.revision
                  );
                  setDetail((d) => (d ? { ...d, role: link.role, revision: link.revision } : d));
                  onRoleChange(detail.company.id, link.role, link.revision);
                } catch (err) {
                  setRoleError(err instanceof Error ? err.message : 'Failed to update role.');
                }
              }}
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
            <p className='text-muted-foreground text-sm'>No contacts assigned to this event yet.</p>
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
                  {c.whatsapp && <div className='text-muted-foreground text-xs'>{c.whatsapp}</div>}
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
                      const updated = await fetchEventCompanyDetail(eventId, companyId);
                      setDetail(updated);
                      // Clear the selected log-interaction contact if it is no longer assigned.
                      setContactId((prev) =>
                        updated.contacts.some((c) => c.id === prev) ? prev : ''
                      );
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
                  {/* #9 — disable all inputs while submit is in-flight */}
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
                {logging && <Icons.spinner aria-hidden className='mr-1.5 size-3.5 animate-spin' />}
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
          {activity.length === 0 ? (
            <p className='text-muted-foreground text-sm'>No activity recorded yet.</p>
          ) : (
            <ol className='space-y-2'>
              {activity.map((item) => (
                <li key={item.id} className='bg-muted rounded-lg px-3 py-2 text-sm'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='font-medium'>{channelLabel(item.channel)}</span>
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
          {/* #7 — show retry on failure; cursor and existing items are preserved */}
          {loadMoreError && (
            <p role='alert' className='text-destructive mt-2 text-xs'>
              {loadMoreError}{' '}
              <Button type='button' variant='ghost' onClick={() => void loadMoreActivity()}>
                Retry
              </Button>
            </p>
          )}
          {activityCursor && !loadMoreError && (
            <Button
              variant='ghost'
              className='mt-2 w-full'
              disabled={loadingMore}
              onClick={() => void loadMoreActivity()}
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </section>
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
