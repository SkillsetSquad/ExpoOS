import { redirectToEventArea } from '@/features/workspace/access';

export default async function DeliverablesRedirect() {
  await redirectToEventArea('deliverables');
  return null;
}
