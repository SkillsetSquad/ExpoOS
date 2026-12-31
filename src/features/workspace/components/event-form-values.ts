import type { EventDetails, EventStatus } from '../event-types';
import { isPublishing } from '../event-types';

/** The form holds every field as the text its input shows. */
export function toValues(
  event: EventDetails | undefined,
  defaults: { currency: string; timezone: string }
) {
  return {
    name: event?.name ?? '',
    slug: event?.slug ?? '',
    status: event?.status ?? ('DRAFT' as EventStatus),
    startDate: event?.startDate ?? '',
    endDate: event?.endDate ?? '',
    country: event?.country ?? '',
    city: event?.city ?? '',
    venue: event?.venue ?? '',
    currency: event?.currency ?? defaults.currency,
    timezone: event?.timezone ?? defaults.timezone,
    expectedAttendance: String(event?.expectedAttendance ?? ''),
    revenueTarget: event?.revenueTarget ?? '',
    expenseBudget: event?.expenseBudget ?? '',
    managerId: event?.managerId ?? ''
  };
}

export type EventValues = ReturnType<typeof toValues>;
export type EventErrors = Partial<Record<keyof EventValues, string>>;

/** Trims text the way the server stores it. */
export function tidyValues(values: EventValues): EventValues {
  return {
    ...values,
    name: values.name.trim(),
    slug: values.slug.replace(/^-+|-+$/g, ''),
    country: values.country.trim(),
    city: values.city.trim(),
    venue: values.venue.trim(),
    expectedAttendance: values.expectedAttendance.trim()
  };
}

const maxAttendance = 2_147_483_647;
const amount = /^\d{1,15}(\.\d{1,3})?$/;

/** Quick feedback only. The server validates every field again. */
export function validateValues(values: EventValues, timezones: string[]) {
  const errors: EventErrors = {};
  const { name, startDate, endDate, status, timezone } = values;
  if (!name) errors.name = 'Enter a name.';
  if (!timezones.includes(timezone)) errors.timezone = 'Choose a timezone from the list.';
  const needsDates = isPublishing(status);
  if (!startDate && (needsDates || endDate)) errors.startDate = 'Enter a start date.';
  if (!endDate && (needsDates || startDate)) errors.endDate = 'Enter an end date.';
  if (startDate && endDate && endDate < startDate)
    errors.endDate = 'End on or after the start date.';
  const attendance = values.expectedAttendance;
  if (attendance && (!/^\d+$/.test(attendance) || Number(attendance) > maxAttendance))
    errors.expectedAttendance = 'Enter a whole number.';
  for (const key of ['revenueTarget', 'expenseBudget'] as const)
    if (values[key] && !amount.test(values[key]))
      errors[key] = 'Use up to 15 digits and 3 decimal places.';
  return errors;
}

/** The body the save operations expect. An omitted field is left as it is. */
export function toPayload(
  values: EventValues,
  { sendSlug, canAssign }: { sendSlug: boolean; canAssign: boolean }
) {
  return {
    ...values,
    slug: sendSlug ? values.slug || undefined : undefined,
    startDate: values.startDate || null,
    endDate: values.endDate || null,
    country: values.country || null,
    city: values.city || null,
    venue: values.venue || null,
    expectedAttendance: values.expectedAttendance ? Number(values.expectedAttendance) : null,
    revenueTarget: values.revenueTarget || null,
    expenseBudget: values.expenseBudget || null,
    managerId: canAssign ? values.managerId || null : undefined
  };
}
