import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { localAuth } from '@/features/auth/config';
import { readAccount } from '@/features/auth/operations';
import { needsFirstOwner } from '@/features/auth/owner-signup';
import { getPrisma } from '@/server/db/prisma';
import { activeMembership, workspaceEvents } from './data';
import { eventPath, managesWorkspace, type EventArea } from './model';

/** The browser writes this as events are opened. It is a preference, never a permission. */
export const lastEventCookie = localAuth ? 'expoos-last-event' : '__Host-expoos-last-event';

export const workspaceAccess = cache(async () => {
  const user = await readAccount();
  if (!user) redirect('/sign-in');
  const db = getPrisma();
  const member = await activeMembership(db, user.id);
  if (!member && (await needsFirstOwner())) redirect('/sign-up');
  const events = member ? await workspaceEvents(member) : [];
  const preference = (await cookies()).get(lastEventCookie)?.value;
  return {
    user,
    member,
    events,
    preference,
    activeEvent: events.find((e) => e.id === preference) ?? events[0]
  };
});

export async function requireWorkspaceManager() {
  const access = await workspaceAccess();
  if (!access.member || !managesWorkspace(access.member.role)) notFound();
  return { ...access, member: access.member };
}

export async function enterEvent(id: string, area?: EventArea) {
  const access = await workspaceAccess();
  const event = access.events.find((item) => item.id === id);
  if (!event) notFound();
  if (!area) redirect(eventPath(id, event.areas[0]));
  if (!event.areas.includes(area)) notFound();
  return { event, user: access.user };
}

/** Sends the area-only URLs, such as /dashboard/leads, to a specific event. */
export async function redirectToEventArea(area: EventArea, query?: URLSearchParams) {
  const access = await workspaceAccess();
  const eligible =
    area === 'overview'
      ? access.events
      : access.events.filter((event) => event.areas.includes(area));
  const event = eligible.find((item) => item.id === access.preference) ?? eligible[0];
  if (event) {
    const path = eventPath(event.id, event.areas.includes(area) ? area : event.areas[0]);
    redirect(query?.size ? path + '?' + query : path);
  }
  if (area !== 'overview') notFound();
  return access;
}
