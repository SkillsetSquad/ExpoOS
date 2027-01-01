'use client';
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
  SidebarMenuItem,
  useSidebar
} from '@/components/ui/sidebar';
import { BrandMark } from '@/components/brand-mark';
import { UserAvatarProfile } from '@/components/user-avatar-profile';
import { useWorkspaceNavigation } from '@/features/workspace/components/navigation';
import { useAccount, signOut } from './providers';
import { cn } from '@/lib/utils';
import type { NavGroup, NavItem } from '@/types';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Icons } from '../icons';

// Nav styling lives here so ui/sidebar.tsx stays identical to upstream.
// Active = a yellow number-plate pill with ink text. Hover is a faint wash of the text colour,
// so a hovered item never reads as a second active one.
const itemClass =
  'text-sidebar-foreground/80 hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground data-active:bg-sidebar-accent data-active:font-semibold data-active:text-sidebar-accent-foreground data-active:hover:bg-sidebar-accent data-active:hover:text-sidebar-accent-foreground [&>svg]:text-sidebar-foreground/60 data-active:[&>svg:first-child]:text-sidebar-primary';
// 4px horizontal padding on the icon rail lets 32px buttons fit the 2.375rem rail
const railPadding = 'group-data-[collapsible=icon]:px-1';

export default function AppSidebar() {
  const user = useAccount()?.user;
  const pathname = usePathname();
  const { groups: filteredGroups, organizationName, homePath } = useWorkspaceNavigation();
  const activeUrl = getActiveUrl(pathname, filteredGroups);
  const displayName = user?.fullName?.trim() || user?.username;

  return (
    <Sidebar collapsible='icon' variant='inset'>
      <SidebarHeader className={railPadding}>
        <div aria-hidden className='painted-stripe mb-1 h-3 rounded-sm' />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size='lg'
              tooltip={organizationName}
              render={<Link href={homePath} aria-label={`${organizationName} dashboard`} />}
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
              {group.items.map((item, index) =>
                item.parent ? (
                  group.items.findIndex((child) => child.parent === item.parent) === index && (
                    <NavDisclosure
                      key={item.parent}
                      title={item.parent}
                      items={group.items.filter((child) => child.parent === item.parent)}
                      activeUrl={activeUrl}
                    />
                  )
                ) : (
                  <NavMainItem key={item.url} item={item} active={item.url === activeUrl} />
                )
              )}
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

// The longest matching URL selects the most specific navigation item.
function getActiveUrl(pathname: string, groups: NavGroup[]) {
  return groups
    .flatMap((group) => group.items.map((item) => item.url))
    .filter((url) => pathname === url || pathname.startsWith(url + '/'))
    .toSorted((a, b) => b.length - a.length)[0];
}

function NavDisclosure({
  title,
  items,
  activeUrl
}: {
  title: string;
  items: NavItem[];
  activeUrl?: string;
}) {
  const { state, isMobile } = useSidebar();
  const { navigate } = useWorkspaceNavigation();
  const active = items.some((item) => item.url === activeUrl);
  const [expanded, setExpanded] = useState<boolean>();
  const open = expanded ?? (active && !isMobile);
  const Icon = Icons.galleryVerticalEnd;
  if (!isMobile && state === 'collapsed')
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton aria-label={title} isActive={active} className={itemClass} />
            }
          >
            <Icon />
          </DropdownMenuTrigger>
          <DropdownMenuContent side='right' align='start'>
            {items.map((item) => {
              const Child = Icons[item.icon];
              return (
                <DropdownMenuItem
                  key={item.url}
                  className='min-h-11'
                  aria-current={activeUrl === item.url ? 'page' : undefined}
                  onClick={() => navigate(item.url)}
                >
                  <Child />
                  {item.title}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        aria-expanded={open}
        onClick={() => setExpanded(!open)}
        className={cn(itemClass, 'min-h-11', active && 'border-sidebar-primary/50 border-l-2')}
      >
        <Icon />
        <span>{title}</span>
        <Icons.chevronDown className={cn('ml-auto', open && 'rotate-180')} />
      </SidebarMenuButton>
      {open && (
        <SidebarMenu className='pl-4'>
          {items.map((item) => (
            <NavMainItem key={item.url} item={item} active={item.url === activeUrl} />
          ))}
        </SidebarMenu>
      )}
    </SidebarMenuItem>
  );
}

function NavMainItem({ item, active }: { item: NavItem; active: boolean }) {
  const { setOpenMobile } = useSidebar();
  const { guardNavigation } = useWorkspaceNavigation();
  const Icon = Icons[item.icon];

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <Link
            href={item.url}
            aria-label={item.title}
            aria-current={active ? 'page' : undefined}
            onNavigate={(event) => {
              if (guardNavigation(item.url)) event.preventDefault();
            }}
          />
        }
        tooltip={item.title}
        isActive={active}
        className={cn(itemClass, item.parent && 'min-h-11')}
        onClick={() => setOpenMobile(false)}
      >
        <Icon />
        <span>{item.title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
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
