import type { Metadata } from 'next';
import { listCompanies } from '@/features/companies/directory';
import { DirectoryView } from '@/features/company-directory/directory-view';
import { toSummaries, type CompanySummaryRaw } from '@/features/company-directory/types';
import type { PagedResult } from '@/features/companies/components/types';
import { requireWorkspaceManager } from '@/features/workspace/access';

export const metadata: Metadata = { title: 'Companies' };

export default async function CompaniesPage() {
  // Gate: Owner and Admin only.
  const { user } = await requireWorkspaceManager();
  // The same shape the API sends, with dates as strings.
  const first = JSON.parse(
    JSON.stringify(await listCompanies(user.id, {}))
  ) as PagedResult<CompanySummaryRaw>;
  return <DirectoryView initial={toSummaries(first)} />;
}
