import type { NavGroup } from '@/types';
export const navGroups: NavGroup[] = [
  {
    label: '',
    items: [
      { title: 'Dashboard', url: '/admin/dashboard/overview', icon: 'dashboard' },
      { title: 'Account security', url: '/admin/dashboard/account', icon: 'lock' }
    ]
  }
];
