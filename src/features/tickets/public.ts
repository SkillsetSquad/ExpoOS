import 'server-only';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import type { Prisma, TicketType, Event } from '@prisma/expoos-client';
import { z } from 'zod';
import { isoDate, workspaceSnapshot, type Transaction } from '@/features/workspace/data';
import { organizationId } from '@/features/workspace/model';
import { readEmailSettings } from '@/features/email/data';
import { countInWindow } from '@/server/rate-limit';
import { availability } from './availability';
import { activeHolds, heldCount, issuedCount, placeChecker, usesStock } from './capacity';
import { verifyCredential } from './credentials';
import type { PublicTicket } from './api';

type PublicRow = TicketType & { category: { name: string } | null };
const activeEvents = ['PUBLISHED', 'LIVE'] as const;
const listedTypes = { control: { in: ['OPEN', 'PAUSED'] } } satisfies Prisma.TicketTypeWhereInput;

export function publicEvent(tx: Transaction, slug: unknown) {
  return typeof slug === 'string' && /^[a-z\d-]{1,100}$/.test(slug)
    ? tx.event.findFirst({
        where: { organizationId, slug, everPublished: true, status: { in: [...activeEvents] } }
      })
    : null;
}

/** Whether visitors may register for this type themselves, when it is available. */
export const openToVisitors = (event: Event, type: TicketType) =>
  event.publicCheckout &&
  type.pricing === 'FREE' &&
  !type.approvalRequired &&
  type.minPurchase <= 1 &&
  (['PUBLIC', 'HIDDEN', 'ACCESS_CODE'] as const).some((item) => item === type.visibility);

/** The ticket code only ever goes by email, so checkout needs it. */
export async function checkoutEmailReady(tx: Transaction) {
  const smtp = await readEmailSettings(tx);
  return Boolean(smtp?.hostname && smtp.passwordEncrypted && smtp.fromAddress);
}

function card(
  event: Event,
  type: PublicRow,
  taken: number,
  full: string | null,
  now: Date,
  emailReady: boolean
): PublicTicket {
  const { status } = availability(event, type, taken, full, now);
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
    status,
    checkout: emailReady && status === 'AVAILABLE' && openToVisitors(event, type),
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
    const now = new Date();
    const types = await tx.ticketType.findMany({
      where: { eventId: event.id, visibility: 'PUBLIC', ...listedTypes },
      orderBy: [{ category: { position: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
      include: {
        category: { select: { name: true } },
        _count: {
          select: { issuances: { where: usesStock }, holds: { where: activeHolds(now) } }
        }
      }
    });
    const full = placeChecker(tx, event, now);
    const emailReady = await checkoutEmailReady(tx);
    const items: PublicTicket[] = [];
    // One at a time: a transaction runs its queries on a single connection.
    for (const { _count: count, ...type } of types)
      items.push(
        card(event, type, count.issuances + count.holds, await full(type), now, emailReady)
      );
    return { name: event.name, timezone: event.timezone, items };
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

export const withinLimit = async (key: string, limit: number, now: Date) =>
  (await countInWindow('tickets/' + key, now.getTime())).count <= limit;

/** A stand-in for the visitor's address, or null where the proxy does not send one. */
export function clientKey(request: Request | undefined) {
  const ip = request?.headers.get('x-real-ip') ?? '';
  return isIP(ip) ? createHash('sha256').update(ip).digest('hex') : null;
}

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
      (await issuedCount(tx, verified.ticketId)) + (await heldCount(tx, verified.ticketId, now)),
      await placeChecker(tx, event, now)(verified.ticket),
      now,
      await checkoutEmailReady(tx)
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
  const client = clientKey(request) ?? 'local';
  if (!(await withinLimit('unlock/general/' + client, limits.general, now))) return refuse(429);
  const { eventId, item } = await unlockedTicket(slug, body, now);
  if (item) return Response.json({ items: [item] }, { headers: ticketPublicHeaders });
  const key = eventId ?? 'unknown';
  const allowed =
    (await withinLimit('unlock/' + key + '/' + client, limits.clientFailures, now)) &&
    (await withinLimit('unlock/' + key, limits.eventFailures, now));
  return refuse(allowed ? 404 : 429);
}
