import type { Event, TicketType } from '@prisma/expoos-client';
import { eventLocal } from '@/features/sales/values';
import type { TicketStatus } from './api';

export type SalesEvent = Pick<Event, 'status' | 'timezone' | 'endDate' | 'startDate'>;
export type SalesType = Pick<TicketType, 'control' | 'salesStart' | 'salesEnd' | 'inventory'>;

export function availability(
  event: SalesEvent,
  type: SalesType,
  /** Tickets issued or held. */
  taken: number,
  /** The event, day or allocation limit that leaves no room, from `placeChecker`. */
  full: string | null,
  now: Date
): { status: TicketStatus; reason: string; capacityFull?: true } {
  if (type.control === 'ARCHIVED') return { status: 'ARCHIVED', reason: 'Ticket type archived' };
  if (type.control === 'DRAFT') return { status: 'DRAFT', reason: 'Ticket type is a draft' };
  const lastDay = event.endDate ?? event.startDate;
  if (
    event.status === 'COMPLETED' ||
    event.status === 'CANCELLED' ||
    (lastDay &&
      eventLocal(now.toISOString(), event.timezone).slice(0, 10) >
        lastDay.toISOString().slice(0, 10)) ||
    (type.salesEnd && now >= type.salesEnd)
  )
    return { status: 'SALES_ENDED', reason: 'Sales window closed' };
  if (type.control === 'PAUSED') return { status: 'PAUSED', reason: 'Sales manually paused' };
  if (type.salesStart && now < type.salesStart)
    return { status: 'SCHEDULED', reason: 'Sales have yet to open' };
  if (taken >= type.inventory) return { status: 'SOLD_OUT', reason: 'Ticket inventory exhausted' };
  if (full) return { status: 'SOLD_OUT', reason: full, capacityFull: true };
  return { status: 'AVAILABLE', reason: 'Available for issuance' };
}
