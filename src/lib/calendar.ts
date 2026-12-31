/**
 * Calendar dates as `YYYY-MM-DD` text, the form the server stores. The maths runs in UTC so
 * daylight saving never shifts a day.
 */

const pattern = /^(\d{4})-(\d{2})-(\d{2})$/;

function utc(year: number, month: number, day: number) {
  const date = new Date(0);
  // setUTCFullYear keeps years below 100 as they are; Date.UTC would add 1900.
  date.setUTCFullYear(year, month, day);
  return date;
}

function toIso(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** Year, zero-based month and day, or null when the text is not a real date. */
export function parseDate(text: string) {
  const match = pattern.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  if (toIso(utc(year, month, day)) !== text) return null;
  return { year, month, day };
}

/** The reader's own date, which can differ from the UTC one. */
export function today(now = new Date()) {
  return toIso(utc(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function addDays(iso: string, days: number) {
  const { year, month, day } = parseDate(iso)!;
  return toIso(utc(year, month, day + days));
}

/** Moves by months, staying on the last day when the target month is shorter. */
export function addMonths(iso: string, months: number) {
  const { year, month, day } = parseDate(iso)!;
  const lastDay = utc(year, month + months + 1, 0).getUTCDate();
  return toIso(utc(year, month + months, Math.min(day, lastDay)));
}

/** Days since Monday, the first column of the grid. */
export function weekday(iso: string) {
  const { year, month, day } = parseDate(iso)!;
  return (utc(year, month, day).getUTCDay() + 6) % 7;
}

/** Six whole weeks around the month, so the calendar keeps one height. */
export function monthWeeks(year: number, month: number) {
  const first = toIso(utc(year, month, 1));
  const start = addDays(first, -weekday(first));
  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day))
  );
}

export function clampDate(iso: string, min?: string, max?: string) {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

export function formatDate(iso: string, options: Intl.DateTimeFormatOptions) {
  const { year, month, day } = parseDate(iso)!;
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(
    utc(year, month, day)
  );
}
