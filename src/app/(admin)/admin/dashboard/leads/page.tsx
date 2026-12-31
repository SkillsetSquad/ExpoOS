import { redirectToEventArea } from '@/features/workspace/access';
import { stageIds } from '@/features/crm/data/sample';

export default async function LeadsPage({
  searchParams
}: {
  searchParams: Promise<{ stage?: string | string[] }>;
}) {
  const { stage } = await searchParams;
  const validStage = stageIds.find((candidate) => candidate === stage);
  await redirectToEventArea(
    'leads',
    validStage ? new URLSearchParams({ stage: validStage }) : undefined
  );
  return null;
}
