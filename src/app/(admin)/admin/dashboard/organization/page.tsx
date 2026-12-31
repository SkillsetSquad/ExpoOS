import { PageShell } from '@/components/layout/page-shell';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { OrganizationForm } from '@/features/workspace/components/organization-form';
import { currencies, currentTimezone, timezones } from '@/features/workspace/validation';

export const metadata = { title: 'Organization' };

export default async function OrganizationPage() {
  const {
    member: { organization }
  } = await requireWorkspaceManager();
  return (
    <PageShell
      title='Organization'
      description='New events use these currency and timezone defaults.'
    >
      <OrganizationForm
        {...organization}
        timezone={currentTimezone(organization.timezone)}
        currencies={currencies}
        timezones={timezones}
      />
    </PageShell>
  );
}
