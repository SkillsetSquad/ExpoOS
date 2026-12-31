'use client';
import { usePathname } from 'next/navigation';
import { useWorkspaceNavigation } from '@/features/workspace/components/navigation';
export function useBreadcrumbs(): { title: string; link?: string }[] {
  const path = usePathname();
  const { groups } = useWorkspaceNavigation();
  const match = groups.flatMap((group) => group.items).find((item) => item.url === path);
  return match ? [{ title: match.title }] : [];
}
