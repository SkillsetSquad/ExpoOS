import { redirect } from 'next/navigation';
import { readAccount } from '@/features/auth/operations';
import { needsFirstOwner } from '@/features/auth/owner-signup';
import { workspaceHome } from '@/features/workspace/model';

export default async function Home() {
  if (await needsFirstOwner()) redirect('/sign-up');
  redirect((await readAccount()) ? workspaceHome : '/sign-in');
}
