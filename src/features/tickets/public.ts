import 'server-only';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import type { Prisma, TicketType, Event } from '@prisma/expoos-client';
import { z } from 'zod';
import { isoDate, workspaceSnapshot, type Transaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { countInWindow } from '@/server/rate-limit';
import { availability } from './availability';
import { issuedCount, registrationCount } from './capacity';
import { verifyCredential } from './credentials';
import type { PublicTicket } from './api';

type PublicRow = TicketType & { category: { name: string } | null };
const activeEvents = ['PUBLISHED', 'LIVE'] as const;
const listedTypes = { control: { in: ['OPEN', 'PAUSED'] } } satisfies Prisma.TicketTypeWhereInput;

function publicEvent(tx: Transaction, slug: unknown) {
  return typeof slug === 'string' && /^[a-z\d-]{1,100}$/.test(slug)
    ? tx.event.findFirst({
        where: { organizationId, slug, everPublished: true, status: { in: [...activeEvents] } }
      })
    : null;
}

function card(
  event: Event,
  type: PublicRow,
  registered: number,
  issued: number,
  now: Date
): PublicTicket {
  return {
    id: type.id,
    name: type.name,
    description: type.description,
    colour: type.colour,
    pricing: type.pricing,
    currency: type.currency,
    price: type.price.toString(),
    taxMode: type.taxMode,
    taxLabel: type.taxLabel,
    taxRate: type.taxRate.toString(),
    status: availability(event, type, registered, issued, now).status,
    category: type.category?.name ?? null,
    benefits: type.benefits,
    terms: type.terms,
    cancellationPolicy: type.cancellationPolicy,
    validFrom: isoDate(type.validFrom) ?? '',
    validThrough: isoDate(type.validThrough) ?? '',
    salesStart: type.salesStart?.toISOString() ?? ''
  };
}

export function catalogue(slug: unknown) {
  return workspaceSnapshot(async (tx) => {
    const event = await publicEvent(tx, slug);
    if (!event) return null;
    const registered = await registrationCount(tx, event.id);
    const now = new Date();
    const types = await tx.ticketType.findMany({
      where: { eventId: event.id, visibility: 'PUBLIC', ...listedTypes },
      orderBy: [{ category: { position: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
      include: {
        category: { select: { name: true } },
        _count: { select: { issuances: { where: { state: 'ISSUED' } } } }
      }
    });
    return {
      name: event.name,
      timezone: event.timezone,
      items: types.map(({ _count: count, ...type }) =>
        card(event, type, registered, count.issuances, now)
      )
    };
  });
}

const unlockInput = z.union([
  z.strictObject({ token: z.string().max(512) }),
  z.strictObject({ code: z.string().max(512) })
]);
export const ticketPublicHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

const refuse = (status: 404 | 429) =>
  Response.json(
    {
      error:
        status === 429
          ? 'Too many attempts. Try again in a minute.'
          : 'This ticket link or code is unavailable.'
    },
    { status, headers: ticketPublicHeaders }
  );

const withinLimit = async (key: string, limit: number, now: Date) =>
  (await countInWindow('tickets/unlock/' + key, now.getTime())).count <= limit;

/** The ticket behind a private link or code, read in one snapshot: anyone may call this. */
function unlockedTicket(slug: unknown, body: unknown, now: Date) {
  return workspaceSnapshot(async (tx) => {
    const event = await publicEvent(tx, slug);
    const parsed = unlockInput.safeParse(body);
    const data = parsed.success ? parsed.data : null;
    const code = data && 'code' in data;
    const value = data ? ('code' in data ? data.code : data.token) : '';
    const verified = await verifyCredential(tx, event?.id ?? null, value.trim(), now);
    if (
      !event ||
      !verified ||
      !data ||
      (code ? verified.visibility !== 'ACCESS_CODE' : verified.visibility === 'ACCESS_CODE') ||
      !listedTypes.control.in.some((control) => control === verified.ticket.control)
    )
      return { eventId: event?.id, item: null };
    const item = card(
      event,
      verified.ticket,
      await registrationCount(tx, event.id),
      await issuedCount(tx, verified.ticketId),
      now
    );
    return { eventId: event.id, item };
  });
}

export async function unlockTicket(
  slug: unknown,
  body: unknown,
  request: Request | undefined,
  limits = { general: 400, clientFailures: 20, eventFailures: 240 }
) {
  const now = new Date();
  const ip = request?.headers.get('x-real-ip') ?? '';
  const client = isIP(ip) ? createHash('sha256').update(ip).digest('hex') : 'local';
  if (!(await withinLimit('general/' + client, limits.general, now))) return refuse(429);
  const { eventId, item } = await unlockedTicket(slug, body, now);
  if (item) return Response.json({ items: [item] }, { headers: ticketPublicHeaders });
  const key = eventId ?? 'unknown';
  const allowed =
    (await withinLimit(key + '/' + client, limits.clientFailures, now)) &&
    (await withinLimit(key, limits.eventFailures, now));
  return refuse(allowed ? 404 : 429);
}
