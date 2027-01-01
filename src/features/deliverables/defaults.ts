import 'server-only';
import type { Transaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { OperationError } from '@/server/entrypoint-policy';
import { addDays } from './dates';

export async function eligibleOwners(tx: Transaction, ids?: string[]) {
  const rows = await tx.membership.findMany({
    where: {
      organizationId,
      removedAt: null,
      user: { disabled: false },
      id: ids ? { in: ids } : undefined
    },
    select: { id: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } }
  });
  return rows.map(({ id, user }) => ({ id, name: user.name }));
}

export async function requireOwners(tx: Transaction, lines: { ownerId?: string | null }[]) {
  const ids = [...new Set(lines.flatMap((l) => (l.ownerId ? [l.ownerId] : [])))];
  if (ids.length && (await eligibleOwners(tx, ids)).length !== ids.length)
    throw new OperationError(400, 'Choose active workspace members for delivery owners.');
}

type Template = {
  label: string;
  quantity: number;
  unit: string;
  department: string | null;
  ownerId: string | null;
  deadline: Date | null;
  deadlineOffsetDays: number | null;
};
export async function deliverySnapshot(
  tx: Transaction,
  lines: Template[],
  startDate: Date | null,
  actor: { id: string; name: string }
) {
  await requireOwners(tx, lines);
  return lines.map(
    ({ label, quantity, unit, department, ownerId, deadline, deadlineOffsetDays }, position) => {
      if (deadlineOffsetDays !== null && startDate)
        deadline = addDays(startDate, deadlineOffsetDays);
      if (!department || !ownerId || !deadline)
        throw new OperationError(
          400,
          'Set department, owner and deadline for “' +
            label +
            '” in the package before confirmation.'
        );
      return {
        label,
        quantity,
        unit,
        department,
        ownerId,
        deadline,
        position,
        history: {
          create: {
            actorId: actor.id,
            actor: actor.name,
            message: 'Created from confirmed package'
          }
        }
      };
    }
  );
}
