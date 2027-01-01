/** A calendar date moved by whole days. Dates are stored as UTC midnight. */
export function addDays(start: Date | string, days: number) {
  const date = new Date(start);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}
