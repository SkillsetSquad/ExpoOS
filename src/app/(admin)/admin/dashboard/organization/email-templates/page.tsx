import { notFound } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { EmailTemplateEditor } from '@/features/email/template-editor';
import { emailTemplateViews } from '@/features/email/template-settings';
import { requireWorkspaceManager } from '@/features/workspace/access';

export const metadata = { title: 'Email templates' };

export default async function EmailTemplatesPage() {
  const { user, member } = await requireWorkspaceManager();
  if (member.role !== 'OWNER') notFound();
  return (
    <PageShell title='Email templates' description='Customize the emails ExpoOS sends.'>
      <EmailTemplateEditor initial={await emailTemplateViews(user.id)} />
    </PageShell>
  );
}
