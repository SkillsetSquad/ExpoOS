import type { Metadata } from 'next';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { CompanyProfileView } from '@/features/company-directory/company-profile-view';

type Props = { params: Promise<{ companyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { companyId } = await params;
  return { title: `Company · ${companyId.slice(0, 8)}` };
}

export default async function CompanyProfilePage({ params }: Props) {
  // Gate: Owner and Admin only.
  const { user } = await requireWorkspaceManager();
  const { companyId } = await params;
  return <CompanyProfileView key={companyId} companyId={companyId} userId={user.id} />;
}
