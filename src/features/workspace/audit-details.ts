import { permissionLabels } from './model';

/** Turns the stored JSON of an audit entry into one readable line. */
export function describeDetails(details: unknown, eventNames: Map<string, string>): string {
  if (Array.isArray(details))
    return details.map((value) => describeDetails(value, eventNames)).join(', ') || 'None';
  if (details === null) return 'None';
  if (typeof details !== 'object')
    return details === 'SALES' || details === 'CHECK_IN' || details === 'ATTENDEES'
      ? permissionLabels[details]
      : String(details);
  return Object.entries(details)
    .map(([key, value]) => {
      if (key === 'eventId' && typeof value === 'string') return eventNames.get(value) ?? 'Event';
      const text = describeDetails(value, eventNames);
      if (key === 'permission') return text;
      return key.replace(/([A-Z])/g, ' $1').toLowerCase() + ': ' + text;
    })
    .join(' · ');
}
