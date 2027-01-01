import type { NavGroup } from '@/types';
export const navGroups: NavGroup[] = [
  {
    label: '',
    items: [
      { title: 'Dashboard', url: '/admin/dashboard/overview', icon: 'dashboard' },
      { title: 'Sales CRM', url: '/admin/dashboard/leads', icon: 'building' },
      { title: 'Event Companies', url: '/admin/dashboard/companies', icon: 'briefcase' },
      { title: 'Deliverables', url: '/admin/dashboard/deliverables', icon: 'forms' },
      { title: 'Check-in', url: '/admin/dashboard/check-in', icon: 'badgeCheck' },
      { title: 'Tickets', url: '/admin/dashboard/tickets', icon: 'ticket' },
      { title: 'Event attendees', url: '/admin/dashboard/attendees', icon: 'user' }
    ]
  },
  {
    label: 'Settings',
    items: [{ title: 'Account security', url: '/admin/dashboard/account', icon: 'lock' }]
  }
];
