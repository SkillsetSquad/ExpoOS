import 'server-only';
import type { Transaction } from '@/features/workspace/data';
import { conflict } from '@/features/attendees/common';

export const registrationCount = (tx: Transaction, eventId: string) =>
  tx.attendeeRegistration.count({ where: { eventId, cancelledAt: null } });

export async function assertEventSeat(tx: Transaction, eventId: string, capacity: number | null) {
  if (capacity !== null && (await registrationCount(tx, eventId)) >= capacity)
    conflict('Event capacity reached.');
}

export const issuedCount = (tx: Transaction, ticketId: string) =>
  tx.ticketIssuance.count({ where: { ticketId, state: 'ISSUED' } });
