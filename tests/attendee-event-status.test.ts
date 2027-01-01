import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { registrationStatus } from '../src/features/attendees/event-status';

describe('registration event status', () => {
  const event = {
    cancelledAt: null,
    startDate: '2027-01-01',
    endDate: '2027-01-02',
    timezone: 'America/Los_Angeles'
  };
  test('remains current through the final local day', () => {
    assert.equal(registrationStatus(event, new Date('2027-01-02T12:00:00Z')), 'upcoming');
    assert.equal(registrationStatus(event, new Date('2027-01-03T07:59:59Z')), 'upcoming');
    assert.equal(registrationStatus(event, new Date('2027-01-03T08:00:00Z')), 'past');
  });
  test('handles single day, undated and cancelled registrations', () => {
    assert.equal(
      registrationStatus({ ...event, endDate: null }, new Date('2027-01-02T07:00:00Z')),
      'upcoming'
    );
    assert.equal(
      registrationStatus({ ...event, startDate: null, endDate: null }, new Date()),
      'undated'
    );
    assert.equal(
      registrationStatus({ ...event, cancelledAt: '2027-01-01' }, new Date()),
      'cancelled'
    );
  });
});
