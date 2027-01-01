import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { buttonVariants } from '@/components/ui/button';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { eventPath, newEventPath } from '@/features/workspace/model';
export const metadata = { title: 'Sponsors' };
export default async function SponsorsPage() {
  const { activeEvent } = await requireWorkspaceManager();
  if (activeEvent) redirect(eventPath(activeEvent.id) + '/sponsors');
  return (
    <PageShell title='Sponsors'>
      <p>Create an event to start adding sponsors.</p>
      <Link className={buttonVariants()} href={newEventPath}>
        New event
      </Link>
    </PageShell>
  );
}
