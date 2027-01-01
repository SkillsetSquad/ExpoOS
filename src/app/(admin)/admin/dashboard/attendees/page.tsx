import { requireWorkspaceManager } from '@/features/workspace/access';
import Directory from '@/features/attendees/directory';
import { listAttendees } from '@/features/attendees/records';

export const metadata = { title: 'Attendees' };
export default async function Page({
  searchParams
}: {
  searchParams: Promise<{ mode?: string; eventId?: string }>;
}) {
  const { user } = await requireWorkspaceManager();
  const { mode, eventId } = await searchParams;
  const target = mode === 'link' && typeof eventId === 'string' ? eventId : '';
  return <Directory key={target} target={target} initial={await listAttendees(user.id, {})} />;
}
