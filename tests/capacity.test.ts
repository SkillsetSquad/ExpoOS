import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  eventDays,
  overflow,
  placeDays,
  stockLevels,
  tally,
  worsened,
  type Limits,
  type Place
} from '@/features/tickets/ledger';

const days = ['2027-03-01', '2027-03-02'];
const allocation = (id: string, capacity: number, counting: 'PER_DAY' | 'EVENT' = 'PER_DAY') => ({
  id,
  name: id,
  capacity,
  counting
});
const venue: Limits = {
  total: null,
  days: days.map((day) => ({ day, capacity: 5000 })),
  allocations: [
    allocation('Public', 4000),
    allocation('Sponsor', 500),
    allocation('Staff', 200),
    allocation('Speakers', 100),
    allocation('Reserved', 200)
  ]
};
const place = (allocationId: string | null, count: number, on = days): Place => ({
  allocationId,
  days: on,
  count
});
/** Why these places cannot be added, if they cannot. */
const refused = (limits: Limits, taken: Place[], want: Place) =>
  worsened(overflow(limits, taken), overflow(limits, [...taken, want]))?.full ?? null;

test('a venue split into allocations keeps each share for its own holders', () => {
  assert.equal(overflow(venue, []).size, 0);
  assert.equal(refused(venue, [place('Public', 3999)], place('Public', 1)), null);
  assert.equal(
    refused(venue, [place('Public', 4000)], place('Public', 1)),
    'Public allocation full'
  );
  assert.equal(refused(venue, [place('Public', 4000)], place('Sponsor', 1)), null);
  // Everything is allocated, so nobody outside an allocation fits, even with the venue empty.
  assert.equal(
    refused(venue, [], place(null, 1)),
    'Remaining places are set aside for allocations'
  );
});

test('a per-day allocation fills day by day, a whole-event one by pass', () => {
  const limits = (counting: 'PER_DAY' | 'EVENT'): Limits => ({
    total: null,
    days: days.map((day) => ({ day, capacity: 10 })),
    allocations: [allocation('Sponsor', 2, counting)]
  });
  const firstDay = [place('Sponsor', 2, [days[0]])];
  assert.equal(refused(limits('PER_DAY'), firstDay, place('Sponsor', 1, [days[1]])), null);
  assert.equal(
    refused(limits('EVENT'), firstDay, place('Sponsor', 1, [days[1]])),
    'Sponsor allocation full'
  );
  // Unsold whole-event passes could all be for one day, so that day keeps room for them.
  assert.equal(tally(limits('EVENT'), [place('Sponsor', 1, [days[0]])]).days[1].committed, 1);
  assert.equal(tally(limits('PER_DAY'), []).days[1].committed, 2);
});

test('a multi-day pass uses every day it covers, and the fullest day refuses it', () => {
  const limits: Limits = {
    total: null,
    days: [
      { day: days[0], capacity: 2 },
      { day: days[1], capacity: 1 }
    ],
    allocations: []
  };
  const taken = [place(null, 1, [days[1]])];
  assert.equal(refused(limits, taken, place(null, 1, [days[0]])), null);
  assert.equal(refused(limits, taken, place(null, 1)), 'Venue full on Mar 2, 2027');
});

test('the total counts people, however many days they come', () => {
  const limits: Limits = { total: 2, days: venue.days, allocations: [] };
  assert.equal(refused(limits, [place(null, 1)], place(null, 1)), null);
  assert.equal(refused(limits, [place(null, 2)], place(null, 1)), 'Event capacity reached');
  // Going from over the limit to no further over it is allowed.
  assert.equal(
    worsened(overflow(limits, [place(null, 3)]), overflow(limits, [place(null, 3)])),
    null
  );
});

test('event days, pass validity and low stock', () => {
  assert.deepEqual(eventDays(new Date('2027-02-28'), new Date('2027-03-01')), [
    '2027-02-28',
    '2027-03-01'
  ]);
  assert.deepEqual(eventDays(null, null), []);
  assert.deepEqual(placeDays(days, days[1], null), [days[1]]);
  assert.deepEqual(placeDays(days, '2030-01-01', null), days);
  const levels = stockLevels(
    { total: 100, days: [], allocations: [] },
    [place(null, 90, [])],
    [
      { id: 'a', name: 'Gone', inventory: 5, taken: 5 },
      { id: 'b', name: 'Plenty', inventory: 100, taken: 1 },
      { id: 'c', name: 'Closed', inventory: 0, taken: 0 }
    ],
    10
  );
  assert.deepEqual(
    levels.map(({ scope, level, left }) => [scope, level, left]),
    [
      ['event', 'LOW', 10],
      ['ticket:a', 'SOLD_OUT', 0]
    ]
  );
});
