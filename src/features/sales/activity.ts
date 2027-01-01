import { z } from 'zod';
import { requireCompany } from '@/features/companies/access';
import { recordInteraction } from '@/features/companies/participation';
import { interactionFields } from '@/features/companies/validation';
import { input } from '@/features/workspace/validation';
import { DownloadResult, OperationError } from '@/server/entrypoint-policy';
import { conflict, findDeal, idQuery, invalid, logChange, type Context } from './context';

const maxAttachments = 20;

export async function details(ctx: Context, query: unknown) {
  const { id: dealId } = await findDeal(ctx, query);
  const activity = await ctx.tx.salesActivity.findMany({
    where: { dealId },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    select: { id: true, author: true, text: true, at: true }
  });
  const attachments = await ctx.tx.salesAttachment.findMany({
    where: { dealId },
    select: { id: true, name: true }
  });
  return { activity, attachments };
}

const note = idQuery.extend({
  requestId: z.uuid(),
  ...interactionFields.pick({ channel: true, summary: true }).shape
});
export async function addNote(ctx: Context, body: unknown) {
  const { tx, actor, eventId } = ctx;
  const { id: dealId, requestId, channel, summary } = input(note, body);
  const deal = await findDeal(ctx, body);
  const text = channel + ' · ' + summary;
  const previous = await tx.salesActivity.findFirst({
    where: { dealId, requestId },
    select: { text: true }
  });
  // A retry repeats the same note. Anything else under this ID would be lost.
  if (previous && previous.text !== text) conflict();
  if (!previous) {
    const { companyId } = deal;
    await requireCompany(tx, ctx.member.organizationId, companyId, true);
    const interaction = await recordInteraction(tx, actor, {
      companyId,
      eventId,
      channel,
      summary,
      occurredAt: new Date()
    });
    await logChange(ctx, deal, text, { requestId, interactionId: interaction.id });
  }
  return { saved: true };
}

export async function upload(ctx: Context, body: unknown) {
  if (!(body instanceof FormData)) invalid('Choose a file.');
  const deal = await findDeal(ctx, { id: body.get('id') });
  const dealId = deal.id;
  const requestId = input(z.uuid(), body.get('requestId'));
  const file = body.get('file');
  if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024)
    invalid('Choose a file up to 5 MB.');
  const data = Buffer.from(await file.arrayBuffer());
  const mime =
    data.subarray(0, 5).toString() === '%PDF-'
      ? 'application/pdf'
      : data.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'image/jpeg'
        : data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'image/png'
          : null;
  const name = file.name.replace(/[\\/]/g, '_').trim();
  if (
    !mime ||
    !name ||
    name.length > 240 ||
    !{ 'application/pdf': /\.pdf$/i, 'image/jpeg': /\.jpe?g$/i, 'image/png': /\.png$/i }[mime].test(
      name
    )
  )
    invalid('Choose a PDF, JPEG or PNG with a matching extension.');
  const previous = await ctx.tx.salesAttachment.findFirst({
    where: { dealId, requestId },
    select: { name: true, data: true }
  });
  if (previous && (previous.name !== name || !data.equals(previous.data))) conflict();
  if (!previous) {
    await requireCompany(ctx.tx, ctx.member.organizationId, deal.companyId, true);
    if ((await ctx.tx.salesAttachment.count({ where: { dealId } })) >= maxAttachments)
      invalid('A deal can hold up to ' + maxAttachments + ' files.');
    await ctx.tx.salesAttachment.create({ data: { dealId, requestId, name, mime, data } });
    await logChange(ctx, deal, 'Attached ' + name);
  }
  return { saved: true };
}
export async function download({ tx, eventId }: Context, query: unknown) {
  const { id } = input(idQuery, query);
  const row = await tx.salesAttachment.findFirst({ where: { id, deal: { eventId } } });
  if (!row) throw new OperationError(404);
  return new DownloadResult(row.data, row.name, row.mime);
}
