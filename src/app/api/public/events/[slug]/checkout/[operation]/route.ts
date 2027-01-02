import { checkout } from '@/features/tickets/checkout';
import { defineRoute } from '@/server/entrypoints';
import type { OperationInput } from '@/server/entrypoint-policy';
import { requireAppOrigin } from '@/server/request-origin';

const run = ({ params, body, request }: OperationInput) => {
  requireAppOrigin(request);
  return checkout(params.slug, params.operation, body, request);
};

const small = defineRoute('public', run, 'json', undefined, 4096);
// Two form definitions can include multiline answers. Keep the original bound on other actions.
const confirmation = defineRoute('public', run, 'json', undefined, 1024 * 1024);

export async function POST(
  request: Request,
  context: {
    params: Promise<{ slug: string; operation: string }>;
  }
) {
  const { operation } = await context.params;
  return (operation === 'confirm' ? confirmation : small)(request, context);
}
