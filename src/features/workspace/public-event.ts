import 'server-only';
import { getPrisma } from '@/server/db/prisma';
import { appOrigin } from '@/features/auth/config';
import { isoDate } from './data';
import { imageKinds, publicStatuses } from './event-types';
import { organizationId } from './model';
import type { Prisma } from '@prisma/expoos-client';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff'
};
const missing = () => Response.json({ error: 'Not found' }, { status: 404, headers });

export async function publicEvent(slug: unknown, kind?: unknown) {
  if (typeof slug !== 'string' || slug.length > 100) return missing();
  const where: Prisma.EventWhereInput = {
    organizationId,
    slug,
    everPublished: true,
    status: { in: publicStatuses }
  };
  const db = getPrisma();
  if (kind !== undefined) {
    const imageKind = imageKinds.find((candidate) => candidate === kind);
    if (!imageKind) return missing();
    const image = await db.eventImage.findFirst({
      where: { kind: imageKind, event: where },
      select: { data: true }
    });
    return image
      ? new Response(new Uint8Array(image.data), {
          headers: { ...headers, 'Content-Type': 'image/webp' }
        })
      : missing();
  }
  const event = await db.event.findFirst({
    where,
    select: {
      name: true,
      slug: true,
      status: true,
      country: true,
      city: true,
      venue: true,
      startDate: true,
      endDate: true,
      timezone: true,
      currency: true,
      images: { select: { kind: true } }
    }
  });
  if (!event) return missing();
  const { images, startDate, endDate, ...fields } = event;
  const url = (key: string) =>
    images.some((image) => image.kind === key)
      ? appOrigin + '/api/public/events/' + slug + '/' + key
      : null;
  return Response.json(
    {
      ...fields,
      startDate: isoDate(startDate),
      endDate: isoDate(endDate),
      logoUrl: url('logo'),
      bannerUrl: url('banner')
    },
    { headers }
  );
}
