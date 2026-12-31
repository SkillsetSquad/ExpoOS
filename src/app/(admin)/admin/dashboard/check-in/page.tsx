import type { Metadata } from 'next';
import { CheckInView } from '@/features/crm/components/checkin-view';
import { requireAccount } from '@/server/admin-session';

export const metadata: Metadata = { title: 'Check-in' };

export default async function CheckIn() {
  await requireAccount();
  return <CheckInView />;
}
