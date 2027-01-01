export function formatMoney(amount: string, currency: string) {
  if (!/^\d+(?:\.\d+)?$/.test(amount)) return amount;
  try {
    const [whole, fraction = ''] = amount.split('.');
    const defaults = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions();
    const digits = Math.max(defaults.maximumFractionDigits ?? 2, fraction.length);
    const formatter = new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
    const parts = formatter.formatToParts(BigInt(whole));
    return parts
      .map((part) =>
        part.type === 'fraction' ? fraction.padEnd(digits, '0').slice(0, digits) : part.value
      )
      .join('');
  } catch {
    return `${amount} ${currency}`;
  }
}

export function priceText(row: {
  pricing: string;
  price: string;
  currency: string;
  taxMode: string;
  taxLabel: string;
}) {
  if (row.pricing === 'FREE') return 'Free';
  const tax =
    row.taxMode === 'NONE'
      ? ''
      : row.taxMode === 'INCLUSIVE'
        ? ` incl. ${row.taxLabel || 'tax'}`
        : ` + ${row.taxLabel || 'tax'}`;
  return formatMoney(row.price, row.currency) + tax;
}

/** Shows a stored instant in the event's zone; plain local text is shown as typed. */
export function formatStamp(value: string, timezone: string) {
  if (!value) return '';
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    try {
      return new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: timezone
      }).format(new Date(value));
    } catch {
      return value;
    }
  }
  return value.replace('T', ' ');
}
