import { notFound, redirect } from 'next/navigation';
import { requireWorkspaceManager } from '@/features/workspace/access';
import AttendeeProfile from '@/features/attendees/profile';
import { attendeeProfile } from '@/features/attendees/records';
import { personPath } from '@/features/attendees/api';
import { OperationError } from '@/server/entrypoint-policy';

export const metadata = { title: 'Attendee profile' };
export default async function Page({ params }: { params: Promise<{ attendeeId: string }> }) {
  const { user } = await requireWorkspaceManager();
  const { attendeeId } = await params;
  const profile = await attendeeProfile(user.id, { id: attendeeId }).catch((error: unknown) => {
    if (error instanceof OperationError && error.status !== 409) notFound();
    throw error;
  });
  if (profile.person.id !== attendeeId) redirect(personPath(profile.person.id));
  return <AttendeeProfile key={attendeeId} initial={profile} />;
}
