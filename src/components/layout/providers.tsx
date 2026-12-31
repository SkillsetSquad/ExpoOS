'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { apiClient } from '@/lib/api-client';
import { toast } from 'sonner';

type Profile = {
  user: { fullName: string; username: string; emailAddresses: { emailAddress: string }[] };
};
const ProfileContext = createContext<Profile | null>(null);
export default function Providers({
  children,
  profile
}: {
  children: ReactNode;
  profile: Profile | null;
}) {
  return <ProfileContext.Provider value={profile}>{children}</ProfileContext.Provider>;
}
export function useAccount() {
  return useContext(ProfileContext);
}
export async function signOut() {
  try {
    await apiClient('/auth/sign-out', { method: 'POST', body: '{}' });
    window.location.replace('/sign-in');
  } catch {
    toast.error('Sign out failed. Your session may still be active.', {
      action: { label: 'Retry', onClick: () => void signOut() }
    });
  }
}
