import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availability, type SalesEvent, type SalesType } from '@/features/tickets/availability';

test('ticket status uses exclusive sales end and the inclusive final event day in the event timezone', () => {
  const event: SalesEvent = {
    status: 'PUBLISHED',
    timezone: 'Asia/Kolkata',
    startDate: null,
    endDate: new Date('2027-03-01')
  };
  const type: SalesType = {
    control: 'OPEN',
    inventory: 5,
    salesStart: new Date('2027-03-01T04:30:00Z'),
    salesEnd: null
  };
  const status = (instant: string) => availability(event, type, 0, null, new Date(instant)).status;
  assert.equal(status('2027-03-01T04:29:59Z'), 'SCHEDULED');
  assert.equal(status('2027-03-01T04:30:00Z'), 'AVAILABLE');
  assert.equal(status('2027-03-01T18:29:59Z'), 'AVAILABLE');
  assert.equal(status('2027-03-01T18:30:00Z'), 'SALES_ENDED');
  const close = new Date('2027-03-01T13:00:00Z');
  assert.equal(
    availability(event, { ...type, salesEnd: close }, 0, null, close).status,
    'SALES_ENDED'
  );
  assert.equal(
    availability(event, { ...type, control: 'PAUSED' }, 5, 'Event capacity reached', close).status,
    'PAUSED'
  );
  assert.equal(
    availability(event, type, 1, 'Event capacity reached', close).reason,
    'Event capacity reached'
  );
});

test('ticket prices retain exact decimal digits above the safe integer range', async () => {
  const { formatMoney } = await import('@/features/tickets/format');
  assert.equal(formatMoney('999999999999999.99', 'USD'), '$999,999,999,999,999.99');
  assert.equal(formatMoney('42.125', 'USD'), '$42.125');
});
