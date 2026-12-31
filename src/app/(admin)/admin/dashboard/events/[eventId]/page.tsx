import { enterEvent } from '@/features/workspace/access';

export default async function EventPage({ params }: { params: Promise<{ eventId: string }> }) {
  await enterEvent((await params).eventId);
  return null;
}
