import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { workspaceHome } from '@/features/workspace/model';

export default function DashboardNotFound() {
  return (
    <PageShell
      title='Page not found'
      description='It may have been removed, or your account may not have access to it.'
    >
      <Button render={<Link aria-label='Go to dashboard' href={workspaceHome} />}>
        Go to dashboard
      </Button>
    </PageShell>
  );
}
