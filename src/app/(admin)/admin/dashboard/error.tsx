'use client';

import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';

export default function DashboardError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <PageShell title='Something went wrong' description='This page could not be loaded.'>
      <Button onClick={() => retry()}>Try again</Button>
    </PageShell>
  );
}
