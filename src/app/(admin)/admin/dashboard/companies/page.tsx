import type { Metadata } from 'next';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { DirectoryView } from '@/features/company-directory/directory-view';

export const metadata: Metadata = { title: 'Companies' };

export default async function CompaniesPage() {
  // Gate: Owner and Admin only.
  await requireWorkspaceManager();
  return <DirectoryView />;
}
