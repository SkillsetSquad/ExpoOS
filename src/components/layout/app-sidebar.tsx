'use client';
import { useState } from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuBadge,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar
} from '@/components/ui/sidebar';
import { BrandMark } from '@/components/brand-mark';
import { UserAvatarProfile } from '@/components/user-avatar-profile';
import { navGroups } from '@/config/nav-config';
import { useAccount, signOut } from './providers';
import { cn } from '@/lib/utils';
import type { NavGroup, NavItem } from '@/types';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Icons } from '../icons';

// Nav styling lives here so ui/sidebar.tsx stays identical to upstream.
// Active = a yellow number-plate pill with ink text. Hover is a faint wash of the text colour,
// so a hovered item never reads as a second active one.
const itemClass =
  'text-sidebar-foreground/80 hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground data-active:bg-sidebar-accent data-active:font-semibold data-active:text-sidebar-accent-foreground data-active:hover:bg-sidebar-accent data-active:hover:text-sidebar-accent-foreground [&>svg]:text-sidebar-foreground/60 data-active:[&>svg:first-child]:text-sidebar-primary';
// A parent whose child is the current page gets weight + icon colour, but not the pill:
// only the actual page is highlighted, so there's one pill per screen.
const branchActiveClass =
  'font-medium text-sidebar-foreground [&>svg:first-child]:text-sidebar-primary';
const subItemClass =
  'text-sidebar-foreground/80 hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground data-active:bg-sidebar-accent data-active:font-semibold data-active:text-sidebar-accent-foreground data-active:hover:bg-sidebar-accent data-active:hover:text-sidebar-accent-foreground';
// 4px horizontal padding on the icon rail lets 32px buttons fit the 2.375rem rail
const railPadding = 'group-data-[collapsible=icon]:px-1';

export default function AppSidebar() {
  const user = useAccount()?.user;
  const pathname = usePathname();
  const filteredGroups = navGroups;
  const activeUrl = getActiveUrl(pathname, filteredGroups);
  const displayName = user?.fullName?.trim() || user?.username;
  const organizationName = 'ExpoOS';

  return (
    <Sidebar collapsible='icon' variant='inset'>
      <SidebarHeader className={railPadding}>
        <div aria-hidden className='painted-stripe mb-1 h-3 rounded-sm' />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size='lg'
              tooltip={organizationName}
              render={
                <Link
                  href='/admin/dashboard/overview'
                  aria-label={`${organizationName} dashboard`}
                />
              }
            >
              <BrandMark />
              <span className='grid min-w-0 flex-1 text-left leading-tight'>
                <span className='truncate font-display text-lg leading-tight'>
                  {organizationName}
                </span>
                {displayName && (
                  <span className='truncate text-xs text-muted-foreground'>{displayName}</span>
                )}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className='overflow-x-hidden'>
        {filteredGroups.map((group) => (
          <SidebarGroup key={group.label || 'ungrouped'} className={railPadding}>
            {group.label && (
              // The rail hides labels by pulling them up over the previous group's last item
              // (-mt-8 + opacity-0); without pointer-events-none they swallow its clicks
              <SidebarGroupLabel className='group-data-[collapsible=icon]:pointer-events-none'>
                {group.label}
              </SidebarGroupLabel>
            )}
            <SidebarMenu className='gap-0.5'>
              {group.items.map((item) => (
                <NavMainItem key={item.url} item={item} activeUrl={activeUrl} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className={cn(railPadding, 'gap-1')}>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
}

function matchesPath(pathname: string, url: string) {
  return pathname === url || (url !== '/' && url !== '#' && pathname.startsWith(`${url}/`));
}

// The longest matching URL selects the most specific navigation item.
function getActiveUrl(pathname: string, groups: NavGroup[]) {
  const collect = (items: NavItem[]): string[] =>
    items.flatMap((item) => [item.url, ...collect(item.items ?? [])]);
  const urls = groups.flatMap((group) => collect(group.items));
  return urls.reduce<string | undefined>(
    (best, url) => (matchesPath(pathname, url) && url.length > (best?.length ?? 0) ? url : best),
    undefined
  );
}

function NavMainItem({ item, activeUrl }: { item: NavItem; activeUrl?: string }) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const [open, setOpen] = useState<boolean>();
  const Icon = item.icon ? Icons[item.icon] : Icons.logo;
  const children = item.items ?? [];
  const closeMobile = () => setOpenMobile(false);

  if (children.length === 0) {
    const active = item.url === activeUrl;
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          render={
            <Link
              href={item.url}
              aria-label={item.title}
              aria-current={active ? 'page' : undefined}
            />
          }
          tooltip={item.title}
          isActive={active}
          className={itemClass}
          onClick={closeMobile}
        >
          <Icon />
          <span>{item.title}</span>
          {item.label && (
            <SidebarMenuBadge
              className={cn(
                'ml-auto',
                item.label === 'Pro'
                  ? 'bg-primary/10 text-primary'
                  : 'bg-sidebar-accent text-sidebar-foreground'
              )}
            >
              {item.label}
            </SidebarMenuBadge>
          )}
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  const hasActiveChild = children.some(
    (child) =>
      child.url === activeUrl ||
      matchesPath(activeUrl ?? '', child.url) ||
      hasDescendant(child, activeUrl)
  );

  // The icon rail hides sub-items, so a group opens its links in a menu to the right instead
  if (state === 'collapsed' && !isMobile) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                tooltip={item.title}
                isActive={hasActiveChild}
                className={cn(
                  itemClass,
                  'data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground'
                )}
              />
            }
          >
            <Icon />
            <span>{item.title}</span>
          </DropdownMenuTrigger>
          {/* Matches the other sidebar menus (org switcher, user menu): 16px off the
              rail, default padding, plain muted label. The group isn't a link, so no icon */}
          <DropdownMenuContent
            side='right'
            align='start'
            sideOffset={16}
            className='w-auto min-w-56'
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel>{item.title}</DropdownMenuLabel>
              {children.map((child) => {
                const ChildIcon = child.icon ? Icons[child.icon] : null;
                const active = child.url === activeUrl;
                return (
                  <DropdownMenuItem
                    key={child.title}
                    render={
                      <Link
                        href={child.url}
                        aria-label={child.title}
                        aria-current={active ? 'page' : undefined}
                      />
                    }
                    className={cn(
                      '[&_svg]:text-muted-foreground',
                      active && 'bg-accent text-accent-foreground font-medium'
                    )}
                  >
                    {ChildIcon && <ChildIcon />}
                    <span className='min-w-0 truncate'>{child.title}</span>
                    {child.label && <NavSubLabel label={child.label} />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  }

  const branchActive = hasActiveChild && item.url !== activeUrl;

  return (
    <Collapsible
      open={open ?? Boolean(item.isActive || hasActiveChild)}
      onOpenChange={setOpen}
      render={<SidebarMenuItem />}
    >
      <CollapsibleTrigger
        render={
          <SidebarMenuButton
            tooltip={item.title}
            isActive={item.url === activeUrl}
            className={cn('group/collapsible', itemClass, branchActive && branchActiveClass)}
          />
        }
      >
        {item.icon && <Icon />}
        <span>{item.title}</span>
        <Icons.chevronRight className='ml-auto transition-transform duration-200 group-data-panel-open/collapsible:rotate-90' />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub className='gap-0.5 py-1'>
          {children.map((child) => {
            const active = child.url === activeUrl;
            if (child.items?.length) {
              const ChildIcon = child.icon ? Icons[child.icon] : null;
              const childActive = child.items.some(
                (nested) => nested.url === activeUrl || hasDescendant(nested, activeUrl)
              );
              return (
                <SidebarMenuSubItem key={child.title}>
                  <Collapsible defaultOpen={childActive}>
                    <CollapsibleTrigger
                      className={cn(
                        'flex h-7 w-full items-center gap-2 rounded-md px-2 text-xs hover:bg-sidebar-foreground/10',
                        childActive && 'font-medium text-sidebar-foreground'
                      )}
                    >
                      {ChildIcon && <ChildIcon className='size-3.5' />}
                      <span>{child.title}</span>
                      <Icons.chevronRight className='ml-auto size-3 transition-transform group-data-panel-open/collapsible:rotate-90' />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub className='ml-2 gap-0.5 border-l pl-2'>
                        {child.items.map((nested) => (
                          <SidebarMenuSubItem key={nested.title}>
                            <SidebarMenuSubButton
                              render={
                                <Link
                                  href={nested.url}
                                  aria-label={nested.title}
                                  aria-current={nested.url === activeUrl ? 'page' : undefined}
                                />
                              }
                              isActive={nested.url === activeUrl}
                              className={subItemClass}
                              onClick={closeMobile}
                            >
                              <span>{nested.title}</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </Collapsible>
                </SidebarMenuSubItem>
              );
            }
            return (
              <SidebarMenuSubItem key={child.title}>
                <SidebarMenuSubButton
                  render={
                    <Link
                      href={child.url}
                      aria-label={child.title}
                      aria-current={active ? 'page' : undefined}
                    />
                  }
                  isActive={active}
                  className={cn(subItemClass, child.description && 'h-auto min-h-10 py-1.5')}
                  onClick={closeMobile}
                >
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate'>{child.title}</span>
                    {child.description && (
                      <span className='text-muted-foreground block truncate text-[11px] font-normal'>
                        {child.description}
                      </span>
                    )}
                  </span>
                  {child.label && <NavSubLabel label={child.label} />}
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            );
          })}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

function NavSubLabel({ label }: { label: string }) {
  return (
    <span
      className={cn(
        'ml-auto shrink-0 rounded-md px-1.5 text-xs',
        label === 'Pro' ? 'bg-primary/10 text-primary' : 'bg-sidebar-accent text-sidebar-foreground'
      )}
    >
      {label}
    </span>
  );
}

function hasDescendant(item: NavItem, activeUrl?: string): boolean {
  return (
    !!activeUrl &&
    (item.items ?? []).some((child) => child.url === activeUrl || hasDescendant(child, activeUrl))
  );
}

function NavUser() {
  const user = useAccount()?.user;

  const router = useRouter();
  const { isMobile, state } = useSidebar();
  const railMenu = state === 'collapsed' && !isMobile;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size='lg'
                className='data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground'
              />
            }
          >
            {user && <UserAvatarProfile className='size-8 rounded-lg' showInfo user={user} />}
            <Icons.chevronsUpDown className='text-muted-foreground ml-auto size-4' />
          </DropdownMenuTrigger>
          {/* Desktop: opens to the right, bottom edge aligned with the content panel
              (alignOffset -8); 8px gap when expanded, 16px off the icon rail.
              Mobile: opens upwards inside the sheet. */}
          <DropdownMenuContent
            className={isMobile ? 'w-(--anchor-width) min-w-60' : 'w-64'}
            side={isMobile ? 'top' : 'right'}
            align={isMobile ? 'start' : 'end'}
            sideOffset={isMobile ? 4 : railMenu ? 16 : 8}
            alignOffset={isMobile ? 0 : -8}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className='text-foreground px-1.5 py-1.5 font-normal'>
                {user && <UserAvatarProfile className='size-8 rounded-lg' showInfo user={user} />}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => router.push('/admin/dashboard/account')}>
                <Icons.account />
                Account security
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => signOut()}>
                <Icons.logout aria-hidden />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
