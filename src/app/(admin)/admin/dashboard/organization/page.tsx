import { emailSettingsView } from '@/features/email/data';
import { EmailSettingsPanel } from '@/features/email/settings-panel';
import { PageShell } from '@/components/layout/page-shell';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { OrganizationForm } from '@/features/workspace/components/organization-form';
import { currencies, currentTimezone, timezones } from '@/features/workspace/validation';

export const metadata = { title: 'Organization' };

export default async function OrganizationPage() {
  const { user, member } = await requireWorkspaceManager();
  const { organization } = member;
  const email = member.role === 'OWNER' ? await emailSettingsView() : null;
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
      {email && <EmailSettingsPanel settings={email} ownerEmail={user.email} />}
    </PageShell>
  );
}
