'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useState,
  useTransition,
  type ReactNode
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { navGroups } from '@/config/nav-config';
import type { NavGroup } from '@/types';
import {
  dashboard,
  eventPath,
  managesWorkspace,
  workspaceHome,
  type EventArea,
  type WorkspaceEvent,
  type WorkspaceRole
} from '../model';

const WorkspaceNavigation = createContext({
  organizationName: 'ExpoOS',
  groups: [] as NavGroup[],
  events: [] as WorkspaceEvent[],
  eventId: undefined as string | undefined,
  homePath: workspaceHome
});

export function WorkspaceNavigationProvider({
  children,
  organizationName,
  role,
  events,
  initialId,
  lastEventCookie
}: {
  children: ReactNode;
  organizationName: string;
  role?: WorkspaceRole;
  events: WorkspaceEvent[];
  initialId?: string;
  lastEventCookie: string;
}) {
  const path = usePathname();
  const routeEvent = path.startsWith(dashboard + '/events/') ? path.split('/')[4] : undefined;
  // The layout is not re-rendered between dashboard pages, so remember the last event opened here.
  const [lastId, setLastId] = useState(initialId);
  if (routeEvent && routeEvent !== lastId && events.some((item) => item.id === routeEvent))
    setLastId(routeEvent);
  const event =
    events.find((item) => item.id === routeEvent) ??
    events.find((item) => item.id === lastId) ??
    events[0];
  // The next full page load opens on the same event.
  useEffect(() => {
    if (!routeEvent || !events.some((item) => item.id === routeEvent)) return;
    const secure = lastEventCookie.startsWith('__Host-') ? '; Secure' : '';
    document.cookie =
      lastEventCookie + '=' + routeEvent + '; Path=/; SameSite=Lax; Max-Age=2592000' + secure;
  }, [routeEvent, events, lastEventCookie]);
  const groups = useMemo<NavGroup[]>(() => {
    const routes = navGroups[0].items.flatMap((item) => {
      const area = item.url.split('/').at(-1) as EventArea;
      if (!event) return area === 'overview' && role ? [item] : [];
      return event.areas.includes(area) ? [{ ...item, url: eventPath(event.id, area) }] : [];
    });
    const settings: NavGroup['items'] = [...navGroups[1].items];
    if (managesWorkspace(role))
      settings.unshift(
        { title: 'Organization', url: dashboard + '/organization', icon: 'building' },
        { title: 'Events', url: dashboard + '/events', icon: 'dashboard' },
        { title: 'Team', url: dashboard + '/team', icon: 'account' },
        { title: 'Activity', url: dashboard + '/activity', icon: 'search' }
      );
    return [
      ...(routes.length ? [{ label: '', items: routes }] : []),
      { label: 'Settings', items: settings }
    ];
  }, [role, event]);

  // Link straight to an area, so opening it needs no redirect.
  const homePath = event ? eventPath(event.id, event.areas[0]) : workspaceHome;

  return (
    <WorkspaceNavigation.Provider
      value={{ organizationName, groups, events, eventId: event?.id, homePath }}
    >
      {children}
    </WorkspaceNavigation.Provider>
  );
}

export function useWorkspaceNavigation() {
  return useContext(WorkspaceNavigation);
}

export function EventSwitcher() {
  const { events, eventId } = useWorkspaceNavigation();
  const router = useRouter();
  const [switching, startSwitch] = useTransition();
  // Shows the choice at once, while the next page is still loading.
  const [shownId, showId] = useOptimistic(eventId);
  if (!events.length) return null;

  function select(id: string) {
    const next = events.find((item) => item.id === id);
    if (!next) return;
    startSwitch(() => {
      showId(id);
      router.push(eventPath(id, next.areas[0]));
    });
  }
  return (
    <div className='min-w-0 shrink'>
      <label className='sr-only' htmlFor='workspace-event'>
        Event
      </label>
      <NativeSelect
        id='workspace-event'
        size='sm'
        value={shownId ?? ''}
        aria-busy={switching}
        onChange={(event) => select(event.target.value)}
        className='max-w-28 sm:max-w-52'
      >
        {events.map((item) => (
          <NativeSelectOption key={item.id} value={item.id}>
            {item.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
