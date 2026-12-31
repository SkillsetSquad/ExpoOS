import type { Metadata } from 'next';
import { LeadsView } from '@/features/crm/components/leads-view';
import { requireAccount } from '@/server/admin-session';

export const metadata: Metadata = { title: 'Leads' };

export default async function Leads() {
  await requireAccount();
  return <LeadsView />;
}
