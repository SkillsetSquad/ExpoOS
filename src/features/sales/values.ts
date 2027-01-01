// Building a formatter is slow, and the board formats every card on each keystroke.
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let found = formatters.get(timeZone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    formatters.set(timeZone, found);
  }
  return found;
}

/** ISO wall-clock input in the event's timezone, independent of the device timezone. */
export function eventLocal(instant: string, timezone: string) {
  const parts = formatter(timezone).formatToParts(new Date(instant));
  const { year, month, day, hour, minute } = Object.fromEntries(
    parts.map(({ type, value }) => [type, value])
  );
  return year + '-' + month + '-' + day + 'T' + hour + ':' + minute;
}

/** Match the database scale without rounding through a floating point number. */
export function thousandths(value: string) {
  if (!/^\d+(?:\.\d{0,3})?$/.test(value)) return BigInt(0);
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(3, '0'));
}
export function decimalAmount(value: bigint) {
  const digits = value.toString().padStart(4, '0');
  return digits.slice(0, -3) + '.' + digits.slice(-3).replace(/(\d\d)0$/, '$1');
}
export function proposalTotal(price: string, units: number) {
  return decimalAmount(
    thousandths(price) * BigInt(Number.isSafeInteger(units) && units > 0 ? units : 0)
  );
}

export function stageTotals(deals: { currency: string; value: string }[]) {
  const totals = new Map<string, bigint>();
  for (const { currency, value } of deals)
    totals.set(currency, (totals.get(currency) ?? BigInt(0)) + thousandths(value));
  return [...totals].map(([code, value]) => code + ' ' + decimalAmount(value)).join(' · ') || '—';
}

export function dueBucket(dueAt: string | null, zone: string) {
  if (!dueAt) return 'none';
  const now = new Date();
  if (new Date(dueAt) < now) return 'late';
  return eventLocal(dueAt, zone).slice(0, 10) === eventLocal(now.toISOString(), zone).slice(0, 10)
    ? 'today'
    : 'upcoming';
}
