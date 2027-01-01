import { eventLocal } from '@/features/sales/values';

export function registrationStatus(
  registration: {
    cancelledAt: string | null;
    startDate: string | null;
    endDate: string | null;
    timezone: string;
  },
  now: Date
): 'cancelled' | 'undated' | 'past' | 'upcoming' {
  if (registration.cancelledAt) return 'cancelled';
  const lastDay = registration.endDate ?? registration.startDate;
  if (!lastDay) return 'undated';
  return lastDay < eventLocal(now.toISOString(), registration.timezone).slice(0, 10)
    ? 'past'
    : 'upcoming';
}
