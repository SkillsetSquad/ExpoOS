'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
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
import { UnsavedChangesDialog } from './unsaved-changes-dialog';

export type SwitchGuard = { save: () => Promise<boolean>; name: string };

type Nav = {
  role?: WorkspaceRole;
  organizationName: string;
  groups: NavGroup[];
  events: WorkspaceEvent[];
  eventId: string | undefined;
  homePath: string;
  guardRef: { current: SwitchGuard | null };
  navigate: (path: string) => void;
  guardNavigation: (path: string) => boolean;
};

const WorkspaceNavigation = createContext<Nav>({
  organizationName: 'ExpoOS',
  groups: [],
  events: [],
  eventId: undefined,
  homePath: workspaceHome,
  guardRef: { current: null },
  navigate: () => {},
  guardNavigation: () => false
});

export function useSwitchGuard(guard: SwitchGuard | null): void {
  const { guardRef } = useContext(WorkspaceNavigation);
  useEffect(() => {
    guardRef.current = guard;
    return () => {
      guardRef.current = null;
    };
  }, [guardRef, guard]);
}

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
  const [lastId, setLastId] = useState(initialId);
  if (routeEvent && routeEvent !== lastId && events.some((item) => item.id === routeEvent))
    setLastId(routeEvent);
  const event =
    events.find((item) => item.id === routeEvent) ??
    events.find((item) => item.id === lastId) ??
    events[0];
  useEffect(() => {
    if (!routeEvent || !events.some((item) => item.id === routeEvent)) return;
    const secure = lastEventCookie.startsWith('__Host-') ? '; Secure' : '';
    document.cookie =
      lastEventCookie + '=' + routeEvent + '; Path=/; SameSite=Lax; Max-Age=2592000' + secure;
  }, [routeEvent, events, lastEventCookie]);

  const guardRef = useRef<SwitchGuard | null>(null);
  const router = useRouter();
  const [pending, setPending] = useState<{ path: string; guard: SwitchGuard } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // True when unsaved changes hold the navigation back until the person decides.
  const guardNavigation = useCallback((target: string) => {
    if (!guardRef.current) return false;
    if (!savingRef.current) setPending({ path: target, guard: guardRef.current });
    return true;
  }, []);
  const navigate = useCallback(
    (target: string) => {
      // Staying put would neither save nor discard anything.
      if (target !== path && !guardNavigation(target)) router.push(target);
    },
    [guardNavigation, router, path]
  );
  async function saveAndNavigate() {
    if (!pending || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await pending.guard.save();
      setPending(null);
      if (saved) router.push(pending.path);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  function discardAndNavigate() {
    if (!pending || savingRef.current) return;
    setPending(null);
    router.push(pending.path);
  }

  const anyCanManage = events.some((e) => e.canManage);

  const groups = useMemo<NavGroup[]>(() => {
    const routes = navGroups[0].items.flatMap((item) => {
      const area = item.url.split('/').at(-1) as EventArea;
      if (!event) return area === 'overview' && role ? [item] : [];
      return event.areas.includes(area) ? [{ ...item, url: eventPath(event.id, area) }] : [];
    });
    const settings: NavGroup['items'] = [...navGroups[1].items];
    const eventsItem: NavGroup['items'][number] = {
      title: 'Events',
      url: dashboard + '/events',
      icon: 'calendar'
    };
    const sponsorItem: NavGroup['items'][number] = {
      title: 'Sponsors',
      url: event ? eventPath(event.id) + '/sponsors' : dashboard + '/sponsors',
      icon: 'star'
    };
    if (managesWorkspace(role)) {
      settings.unshift(
        { title: 'Organization', url: dashboard + '/organization', icon: 'building' },
        eventsItem,
        { title: 'Team', url: dashboard + '/team', icon: 'account' },
        { title: 'Companies', url: dashboard + '/companies', icon: 'addressBook' },
        { title: 'Activity', url: dashboard + '/activity', icon: 'search' }
      );
    } else if (anyCanManage) {
      settings.unshift(eventsItem);
    }
    if (event?.areas.includes('companies') || (!event && managesWorkspace(role))) {
      const index = settings.indexOf(eventsItem);
      if (index < 0) routes.push(sponsorItem);
      else {
        eventsItem.parent = sponsorItem.parent = 'Events';
        settings.splice(index + 1, 0, sponsorItem);
      }
    }
    return [
      ...(routes.length ? [{ label: '', items: routes }] : []),
      { label: 'Settings', items: settings }
    ];
  }, [role, event, anyCanManage]);

  const homePath = event ? eventPath(event.id, event.areas[0]) : workspaceHome;

  return (
    <WorkspaceNavigation.Provider
      value={{
        role,
        organizationName,
        groups,
        events,
        eventId: event?.id,
        homePath,
        guardRef,
        navigate,
        guardNavigation
      }}
    >
      {children}
      {pending && (
        <UnsavedChangesDialog
          name={pending.guard.name}
          saving={saving}
          onSave={() => void saveAndNavigate()}
          onDiscard={discardAndNavigate}
          onStay={() => {
            if (!savingRef.current) setPending(null);
          }}
        />
      )}
    </WorkspaceNavigation.Provider>
  );
}

export function useWorkspaceNavigation() {
  return useContext(WorkspaceNavigation);
}
