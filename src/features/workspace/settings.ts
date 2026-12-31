import 'server-only';

import { z } from 'zod';
import { OperationError } from '@/server/entrypoint-policy';
import { audit, requireManager, workspaceTransaction } from './data';
import { organizationId } from './model';
import { currentTimezone, input, organizationSchema } from './validation';

export function updateOrganization(userId: string, body: unknown) {
  const after = input(organizationSchema, body);
  const { original } = input(z.object({ original: organizationSchema }), body);
  return workspaceTransaction(async (tx) => {
    const { user, organization } = await requireManager(tx, userId);
    const { name, currency, timezone } = organization;
    const before = { name, currency, timezone: currentTimezone(timezone) };
    if (JSON.stringify(before) !== JSON.stringify(original))
      throw new OperationError(409, 'Organization settings changed. Reload them before editing.');
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    await tx.organization.update({ where: { id: organizationId }, data: after });
    await audit(tx, {
      action: 'organization.updated',
      actor: user,
      targetLabel: after.name,
      details: { before, after }
    });
  });
}
