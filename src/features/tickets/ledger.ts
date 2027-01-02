/** Capacity arithmetic: which places are taken, and which limit a change would break. */
import { formatDate } from '@/lib/calendar';

/** An event day as people read it, such as "Mar 12, 2027". */
const dayName = (day: string) => formatDate(day, { dateStyle: 'medium' });

export type Counting = 'PER_DAY' | 'EVENT';

export type Limits = {
  /** Registrations over the whole event. */
  total: number | null;
  /** Every event day in order, as YYYY-MM-DD, with its venue limit. Empty without event dates. */
  days: { day: string; capacity: number | null }[];
  allocations: { id: string; name: string; capacity: number; counting: Counting }[];
};

/** So many places in an allocation, or none, on these event days. */
export type Place = { allocationId: string | null; days: string[]; count: number };

const dayMs = 86_400_000;

export function eventDays(start: Date | null, end: Date | null) {
  const first = start ?? end;
  if (!first) return [];
  const last = end ?? first;
  const days: string[] = [];
  for (let at = first.getTime(); at <= last.getTime() && days.length < 366; at += dayMs)
    days.push(new Date(at).toISOString().slice(0, 10));
  return days;
}

/** The event days a pass is good for. A pass that matches none counts on all of them. */
export function placeDays(days: string[], from: string | null, through: string | null) {
  const within = days.filter((day) => (!from || day >= from) && (!through || day <= through));
  return within.length ? within : days;
}

const sum = (places: Place[]) => places.reduce((total, place) => total + place.count, 0);

export function tally(limits: Limits, places: Place[]) {
  const onDay = (list: Place[], day: string) => sum(list.filter((p) => p.days.includes(day)));
  const allocations = limits.allocations.map((allocation) => {
    const own = places.filter((place) => place.allocationId === allocation.id);
    return { ...allocation, used: sum(own), byDay: limits.days.map(({ day }) => onDay(own, day)) };
  });
  const unallocated = places.filter(
    (place) => !limits.allocations.some((allocation) => allocation.id === place.allocationId)
  );
  // Committed places are the ones taken plus the ones still set aside for an allocation.
  const committed =
    sum(unallocated) + allocations.reduce((n, a) => n + Math.max(a.capacity, a.used), 0);
  const days = limits.days.map(({ day, capacity }, index) => ({
    day,
    capacity,
    used: onDay(places, day),
    committed: allocations.reduce(
      (n, a) =>
        n +
        (a.counting === 'PER_DAY'
          ? Math.max(a.capacity, a.byDay[index])
          : // Passes still unsold could all turn out to be for this day.
            a.byDay[index] + Math.max(0, a.capacity - a.used)),
      onDay(unallocated, day)
    )
  }));
  return { total: sum(places), committed, days, allocations };
}

export type Overflow = {
  /** How far past the limit. */
  by: number;
  /** Which limit, to finish a sentence such as "more than … allows". */
  limit: string;
  /** Why one more place is refused. */
  full: string;
};

/** Every limit the places go past, keyed so two states can be compared. */
export function overflow(limits: Limits, places: Place[]) {
  const counts = tally(limits, places);
  const broken = new Map<string, Overflow>();
  const check = (key: string, by: number, limit: string, full: string) => {
    if (by > 0) broken.set(key, { by, limit, full });
  };
  for (const a of counts.allocations) {
    const checkAllocation = (key: string, used: number) =>
      check(key, used - a.capacity, `the ${a.name} allocation`, `${a.name} allocation full`);
    if (a.counting === 'PER_DAY' && limits.days.length)
      limits.days.forEach(({ day }, i) => checkAllocation(`allocation:${a.id}:${day}`, a.byDay[i]));
    else checkAllocation(`allocation:${a.id}`, a.used);
  }
  const setAside = 'Remaining places are set aside for allocations';
  if (limits.total !== null) {
    const limit = 'the event capacity';
    check('total', counts.total - limits.total, limit, 'Event capacity reached');
    check('total:committed', counts.committed - limits.total, limit, setAside);
  }
  for (const { day, capacity, used, committed } of counts.days) {
    if (capacity === null) continue;
    const limit = `the venue capacity on ${dayName(day)}`;
    check(`day:${day}`, used - capacity, limit, `Venue full on ${dayName(day)}`);
    check(`day:${day}:committed`, committed - capacity, limit, setAside);
  }
  return broken;
}

/** The first limit pushed further past by going from one state to the other, if any. */
export function worsened(was: Map<string, Overflow>, is: Map<string, Overflow>) {
  for (const [key, item] of is) if (item.by > (was.get(key)?.by ?? 0)) return item;
  return null;
}

export type StockLevel = {
  scope: string;
  label: string;
  level: 'LOW' | 'SOLD_OUT';
  left: number;
};

/** Everything running low or sold out. A limit of zero is closed, not sold out. */
export function stockLevels(
  limits: Limits,
  places: Place[],
  types: { id: string; name: string; inventory: number; taken: number }[],
  lowPercent: number
) {
  const levels: StockLevel[] = [];
  const check = (scope: string, label: string, used: number, limit: number) => {
    if (limit <= 0) return;
    const left = Math.max(0, limit - used);
    if (left === 0) levels.push({ scope, label, level: 'SOLD_OUT', left });
    else if (left <= Math.ceil((limit * lowPercent) / 100))
      levels.push({ scope, label, level: 'LOW', left });
  };
  const counts = tally(limits, places);
  if (limits.total !== null) check('event', 'Event capacity', counts.total, limits.total);
  for (const { day, used, capacity } of counts.days)
    if (capacity !== null) check(`day:${day}`, `Venue on ${dayName(day)}`, used, capacity);
  for (const a of counts.allocations) {
    const label = `${a.name} allocation`;
    if (a.counting === 'PER_DAY' && limits.days.length)
      limits.days.forEach(({ day }, i) =>
        check(`allocation:${a.id}:${day}`, `${label} on ${dayName(day)}`, a.byDay[i], a.capacity)
      );
    else check(`allocation:${a.id}`, label, a.used, a.capacity);
  }
  for (const type of types)
    check(`ticket:${type.id}`, `${type.name} tickets`, type.taken, type.inventory);
  return levels;
}
