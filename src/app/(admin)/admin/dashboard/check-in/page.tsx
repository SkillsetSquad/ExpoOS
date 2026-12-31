import { redirectToEventArea } from '@/features/workspace/access';

export default async function CheckInPage() {
  await redirectToEventArea('check-in');
  return null;
}
