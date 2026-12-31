import type { Metadata } from 'next';
import { OverviewView } from '@/features/crm/components/overview-view';
import { requireAccount } from '@/server/admin-session';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function Overview() {
  const { user } = await requireAccount();
  return <OverviewView name={user.fullName} />;
}
