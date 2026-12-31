import { requireAccount } from '@/server/admin-session';
import ProfileViewPage from '@/features/profile/components/profile-view-page';
export default async function Account() {
  await requireAccount();
  return <ProfileViewPage />;
}
