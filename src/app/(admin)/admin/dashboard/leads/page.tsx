import { redirectToEventArea } from '@/features/workspace/access';
import { recordId } from '@/features/workspace/validation';

export default async function LeadsPage({
  searchParams
}: {
  searchParams: Promise<{ stage?: string | string[] }>;
}) {
  const { stage } = await searchParams;
  const validStage = recordId.safeParse(stage).data;
  await redirectToEventArea(
    'leads',
    validStage ? new URLSearchParams({ stage: validStage }) : undefined
  );
  return null;
}
