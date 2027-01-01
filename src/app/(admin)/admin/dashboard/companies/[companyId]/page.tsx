import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { companyProfile } from '@/features/companies/directory';
import { CompanyProfileView } from '@/features/company-directory/company-profile-view';
import type { CompanyProfile } from '@/features/company-directory/types';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { OperationError } from '@/server/entrypoint-policy';

type Props = { params: Promise<{ companyId: string }> };

// Cached for the request: the title and the page share one lookup.
const loadProfile = cache(async (companyId: string) => {
  // Gate: Owner and Admin only.
  const { user } = await requireWorkspaceManager();
  try {
    const profile = await companyProfile(user.id, companyId);
    // The same shape the API sends, with dates as strings.
    return { user, profile: JSON.parse(JSON.stringify(profile)) as CompanyProfile };
  } catch (error) {
    if (error instanceof OperationError && error.status === 404) notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { profile } = await loadProfile((await params).companyId);
  return { title: profile.name };
}

export default async function CompanyProfilePage({ params }: Props) {
  const { user, profile } = await loadProfile((await params).companyId);
  return <CompanyProfileView key={profile.id} initialProfile={profile} userId={user.id} />;
}
