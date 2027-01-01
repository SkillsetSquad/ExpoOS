'use client';

import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';

export default function TicketsError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <PageShell title='Something went wrong' description='The tickets could not be loaded.'>
      <Button onClick={() => retry()}>Try again</Button>
    </PageShell>
  );
}
