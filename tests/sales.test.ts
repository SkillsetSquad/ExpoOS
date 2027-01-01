import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventLocal, proposalTotal, thousandths, decimalAmount } from '@/features/sales/values';

test('sales wall times use the event zone across midnight and daylight saving', () => {
  assert.equal(eventLocal('2027-01-01T18:30:00Z', 'Asia/Kolkata'), '2027-01-02T00:00');
  assert.equal(eventLocal('2027-01-01T09:30:00Z', 'America/New_York'), '2027-01-01T04:30');
  assert.equal(eventLocal('2027-06-01T09:30:00Z', 'America/New_York'), '2027-06-01T05:30');
});
test('sales totals preserve three decimal places, even above safe integer range', () => {
  assert.equal(proposalTotal('0.125', 3), '0.375');
  assert.equal(proposalTotal('999999999999999.999', 1000000), '999999999999999999000.00');
  assert.equal(decimalAmount(thousandths('0.005') + thousandths('0.005')), '0.01');
});
