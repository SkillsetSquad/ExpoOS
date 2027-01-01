import { PageShell } from '@/components/layout/page-shell';
import { KeysPanel } from '@/features/api/components/keys-panel';
import { SectionNav } from '@/features/api/components/section-nav';
import { listApiKeys } from '@/features/api/keys';
import { resourceIds, resources } from '@/features/api/scopes';
import { requireWorkspaceManager } from '@/features/workspace/access';

export const metadata = { title: 'API' };

function permissions(scopes: string[]) {
  return resourceIds
    .flatMap((id) => {
      if (scopes.includes(id + ':write')) return [resources[id].label + ' (read and write)'];
      return scopes.includes(id + ':read') ? [resources[id].label + ' (read)'] : [];
    })
    .join(', ');
}

export default async function ApiPage() {
  const { member, user, events } = await requireWorkspaceManager();
  const format = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: member.organization.timezone
  });
  const date = (value: Date | null) => (value ? format.format(value) : null);
  const names = new Map(events.map((event) => [event.id, event.name]));
  const keys = await listApiKeys(user.id);
  return (
    <PageShell title='API' description='Connect your website, CRM and other tools to ExpoOS.'>
      <SectionNav current='Keys' />
      <KeysPanel
        events={events.map(({ id, name }) => ({ id, name }))}
        keys={keys.map((key) => ({
          id: key.id,
          name: key.name,
          prefix: key.prefix,
          events: key.allEvents
            ? 'All events'
            : key.eventIds.map((id) => names.get(id) ?? 'Removed event').join(', '),
          permissions: permissions(key.scopes),
          created: date(key.createdAt) + ' by ' + key.createdByName,
          lastUsed: date(key.lastUsedAt),
          revoked: date(key.revokedAt)
        }))}
      />
    </PageShell>
  );
}
