import 'server-only';
import sharp from 'sharp';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import {
  activeMembership,
  audit,
  requireManager,
  visibleEvents,
  workspaceTransaction
} from './data';
import { imageKinds, maxImageBytes, type ImageKind } from './event-types';
import { requireEventEditor, saveEvent } from './events';
import { eventSchema, input } from './validation';

export const eventDetailsLimit = 64 * 1024;
export const createEventUploadLimit =
  imageKinds.length * maxImageBytes + eventDetailsLimit + 16 * 1024;

export async function createEventWithImages(userId: string, form: unknown) {
  if (!(form instanceof FormData)) throw new OperationError(400);
  await requireManager(getPrisma(), userId);
  const details = form.get('details');
  if (typeof details !== 'string' || Buffer.byteLength(details) > eventDetailsLimit)
    throw new OperationError(400, 'Invalid event details.');
  let body: unknown;
  try {
    body = JSON.parse(details);
  } catch {
    throw new OperationError(400, 'Invalid event details.');
  }
  input(eventSchema, body);
  const images = [];
  for (const kind of imageKinds) {
    const file = form.get(kind);
    if (file === null) continue;
    try {
      images.push({ kind, data: await convertEventImage(file, kind) });
    } catch (error) {
      if (error instanceof OperationError)
        throw new OperationError(
          error.status,
          kind === 'logo' ? `Logo: ${error.message}` : `Banner: ${error.message}`
        );
      throw error;
    }
  }
  return saveEvent(userId, body, undefined, images);
}

function imageKind(value: unknown): ImageKind {
  const kind = imageKinds.find((candidate) => candidate === value);
  if (!kind) throw new OperationError(404);
  return kind;
}

export async function readImage(userId: string, eventId: string, value: unknown) {
  const kind = imageKind(value);
  const db = getPrisma();
  const member = await activeMembership(db, userId);
  if (!member) throw new OperationError(404);
  const image = await db.eventImage.findFirst({
    where: { eventId, kind, event: visibleEvents(member) },
    select: { data: true }
  });
  if (!image) throw new OperationError(404);
  return image.data;
}

/** Re-encodes an upload as WebP, which also strips its metadata, including any location. */
export async function convertEventImage(file: FormDataEntryValue | null, kind: ImageKind) {
  if (!file || typeof file === 'string' || file.size > maxImageBytes)
    throw new OperationError(400, 'Choose an image up to 5 MB.');
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const image = sharp(bytes, {
      limitInputPixels: 24000000,
      failOn: 'warning'
    });
    const metadata = await image.metadata();
    if (
      !['jpeg', 'png', 'webp'].includes(metadata.format) ||
      (metadata.pages ?? 1) > 1 ||
      (metadata.format === 'png' && hasPngAnimation(bytes))
    )
      throw new Error();
    const size = kind === 'logo' ? 640 : 2400;
    return new Uint8Array(
      await image
        .rotate()
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 88 })
        .toBuffer()
    );
  } catch {
    throw new OperationError(
      400,
      'Use a valid, still JPEG, PNG or WebP image up to 24 megapixels.'
    );
  }
}

// Sharp does not expose APNG frames through metadata.pages. Walk PNG chunks rather
// than searching compressed image data, which can contain the same byte sequence.
function hasPngAnimation(bytes: Buffer) {
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) throw new Error('Invalid PNG chunk');
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (type === 'acTL') return true;
    if (type === 'IEND') break;
    offset += length + 12;
  }
  return false;
}

export async function saveImage(userId: string, id: string, value: unknown, form: unknown) {
  const kind = imageKind(value);
  if (!(form instanceof FormData) || !/^\d+$/.test(String(form.get('revision'))))
    throw new OperationError(400);
  await requireEventEditor(getPrisma(), userId, id);
  const data = form.get('remove') === '1' ? null : await convertEventImage(form.get('file'), kind);
  return workspaceTransaction(async (tx) => {
    const { member, previous } = await requireEventEditor(tx, userId, id);
    if (previous.revision !== Number(form.get('revision')))
      throw new OperationError(409, 'Event changed. Reload before updating images.');
    const key = { eventId: id, kind };
    if (data)
      await tx.eventImage.upsert({
        where: { eventId_kind: key },
        create: { ...key, data },
        update: { data }
      });
    else await tx.eventImage.deleteMany({ where: key });
    const saved = await tx.event.update({
      where: { id },
      data: { revision: { increment: 1 } },
      select: { revision: true }
    });
    await audit(tx, {
      action: 'event.updated',
      actor: member.user,
      eventId: id,
      targetId: id,
      targetLabel: previous.name,
      details: { [kind]: data ? 'Uploaded' : 'Removed' }
    });
    return saved;
  });
}
