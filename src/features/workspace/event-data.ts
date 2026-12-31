import 'server-only';
import { notFound } from 'next/navigation';
import { getPrisma } from '@/server/db/prisma';
import { workspaceAccess } from './access';
import { editableEvents, imageUrl, isoDate } from './data';
import type { EventDetails } from './event-types';
import { managesWorkspace, organizationId } from './model';
import { currencies, currentTimezone, timezones } from './validation';

async function requireMember() {
  const { member } = await workspaceAccess();
  if (!member) notFound();
  return member;
}

type Member = Awaited<ReturnType<typeof requireMember>>;

/** The events this member may edit, or just the one asked for. */
async function findEvents(member: Member, id?: string): Promise<EventDetails[]> {
  const rows = await getPrisma().event.findMany({
    where: { id, ...editableEvents(member) },
    include: {
      images: { select: { kind: true } },
      manager: { select: { user: { select: { name: true } } } }
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
  });
  // Listed field by field: everything here can reach the browser.
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    everPublished: row.everPublished,
    revision: row.revision,
    currency: row.currency,
    timezone: currentTimezone(row.timezone),
    startDate: isoDate(row.startDate),
    endDate: isoDate(row.endDate),
    country: row.country,
    city: row.city,
    venue: row.venue,
    expectedAttendance: row.expectedAttendance,
    revenueTarget: row.revenueTarget?.toFixed() ?? null,
    expenseBudget: row.expenseBudget?.toFixed() ?? null,
    managerId: row.managerId,
    managerName: row.manager?.user.name ?? null,
    logoUrl: imageUrl(row, 'logo'),
    bannerUrl: imageUrl(row, 'banner')
  }));
}

export async function managedEvents() {
  const member = await requireMember();
  const canCreate = managesWorkspace(member.role);
  const events = await findEvents(member);
  if (!canCreate && !events.length) notFound();
  return { events, canCreate };
}

export async function managedEvent(id: string) {
  const [event] = await findEvents(await requireMember(), id);
  if (!event) notFound();
  return event;
}

/** Everything the event form needs. Without an ID it is the form for a new event. */
export async function editorData(id?: string) {
  const member = await requireMember();
  const canAssign = managesWorkspace(member.role);
  if (!id && !canAssign) notFound();
  const [event, members] = await Promise.all([
    id ? managedEvent(id) : undefined,
    canAssign
      ? getPrisma().membership.findMany({
          where: { organizationId, removedAt: null, user: { disabled: false } },
          select: { id: true, user: { select: { name: true } } },
          orderBy: { user: { name: 'asc' } }
        })
      : []
  ]);
  const { currency, timezone } = member.organization;
  return {
    event,
    defaults: { currency, timezone: currentTimezone(timezone) },
    currencies,
    timezones,
    managers: members.map(({ id, user }) => ({ id, name: user.name })),
    canAssign
  };
}
