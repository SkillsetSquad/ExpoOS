'use client';
import { usePathname } from 'next/navigation';
import { navGroups } from '@/config/nav-config';
export function useBreadcrumbs(): { title: string; link?: string }[] {
  const path = usePathname();
  const match = navGroups[0].items.find((item) => item.url === path);
  return match ? [{ title: match.title }] : [];
}
