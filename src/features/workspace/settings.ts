import 'server-only';
import { z } from 'zod';
import { OperationError } from '@/server/entrypoint-policy';
import { audit, requireManager, workspaceTransaction } from './data';
import { organizationId } from './model';
import { currentTimezone, eventSchema, input, organizationSchema } from './validation';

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

export function isoDate(value: Date | null) {
  return value?.toISOString().slice(0, 10) ?? null;
}

export function saveEvent(userId: string, body: unknown, id?: string) {
  const after = input(eventSchema, body);
  const original = id ? input(z.object({ original: eventSchema }), body).original : null;
  const dates = {
    startDate: after.startDate ? new Date(after.startDate + 'T00:00:00Z') : null,
    endDate: after.endDate ? new Date(after.endDate + 'T00:00:00Z') : null
  };
  return workspaceTransaction(async (tx) => {
    const { user, organization } = await requireManager(tx, userId);
    if (id) {
      const previous = await tx.event.findUnique({ where: { id, organizationId } });
      if (!previous) throw new OperationError(404);
      const before = {
        name: previous.name,
        startDate: isoDate(previous.startDate),
        endDate: isoDate(previous.endDate)
      };
      if (JSON.stringify(before) !== JSON.stringify(original))
        throw new OperationError(409, 'Event settings changed. Reload them before editing.');
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await tx.event.update({
          where: { id, organizationId },
          data: { name: after.name, ...dates }
        });
        await audit(tx, {
          action: 'event.updated',
          actor: user,
          eventId: id,
          targetId: id,
          targetLabel: after.name,
          details: { before, after }
        });
      }
      return { id };
    }
    const { currency, timezone } = organization;
    const event = await tx.event.create({
      data: { organizationId, name: after.name, ...dates, currency, timezone }
    });
    await audit(tx, {
      action: 'event.created',
      actor: user,
      eventId: event.id,
      targetId: event.id,
      targetLabel: after.name,
      details: { after: { ...after, currency, timezone } }
    });
    return { id: event.id };
  });
}
