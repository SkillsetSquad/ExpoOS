import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { redirectToEventArea } from '@/features/workspace/access';
import { dashboard, managesWorkspace } from '@/features/workspace/model';

export const metadata = { title: 'Dashboard' };

export default async function OverviewPage() {
  const { member } = await redirectToEventArea('overview');
  const manager = managesWorkspace(member?.role);
  return (
    <PageShell
      title={
        manager
          ? 'Create your first event'
          : member
            ? 'Awaiting event access'
            : 'Team access required'
      }
    >
      <p className='text-muted-foreground max-w-md text-sm'>
        {manager
          ? 'Create an event to open its dashboard and assign staff.'
          : member
            ? 'A team admin can assign you to an event.'
            : 'Open the invitation sent by your team to join the workspace.'}
      </p>
      {manager && (
        <Button render={<Link aria-label='Open Events' href={dashboard + '/events'} />}>
          Open Events
        </Button>
      )}
      {!member && (
        <Button variant='outline' render={<Link aria-label='Open invitation' href='/invite' />}>
          Open invitation
        </Button>
      )}
    </PageShell>
  );
}
