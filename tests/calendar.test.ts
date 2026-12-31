import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  addMonths,
  clampDate,
  monthWeeks,
  parseDate,
  today,
  weekday
} from '@/lib/calendar';

test('calendar rejects text that is not a real date', () => {
  for (const text of ['', '2026-02-29', '2026-13-01', '2026-1-1', 'tomorrow'])
    assert.equal(parseDate(text), null);
  assert.deepEqual(parseDate('2028-02-29'), { year: 2028, month: 1, day: 29 });
});

test('calendar crosses month and year ends', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
});

test('calendar stays in the target month when it is shorter', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2027-01-15', -1), '2026-12-15');
});

test('calendar lays out six weeks starting on Monday', () => {
  const weeks = monthWeeks(2027, 0);
  assert.equal(weeks.length, 6);
  assert.equal(weeks[0][0], '2026-12-28');
  assert.ok(weeks.every((week) => week.length === 7 && weekday(week[0]) === 0));
  assert.ok(weeks.flat().includes('2027-01-31'));
});

test('calendar keeps a date inside its bounds', () => {
  assert.equal(clampDate('2027-01-01', '2027-02-01'), '2027-02-01');
  assert.equal(clampDate('2027-03-01', undefined, '2027-02-01'), '2027-02-01');
  assert.equal(clampDate('2027-01-01'), '2027-01-01');
});

test('calendar reads the local date for today', () => {
  assert.equal(today(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
});
