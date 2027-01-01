import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EventPreview } from '@/features/workspace/components/event-preview';

test('event preview shows a venue without a city or country', () => {
  const html = renderToStaticMarkup(
    createElement(EventPreview, {
      name: 'Preview',
      status: 'DRAFT',
      startDate: '',
      endDate: '',
      venue: 'Expo Hall',
      city: '',
      country: '',
      images: { logo: null, banner: null }
    })
  );
  assert.match(html, /Expo Hall/);
});
import { appHost, appOrigin } from '@/features/auth/config';
import { authEndpoint } from '@/features/auth/operations';
import { invitationStatus } from '@/features/workspace/invitations';
import { eventAreasFor } from '@/features/workspace/model';
import { eventSchema, inviteSchema, organizationSchema } from '@/features/workspace/validation';
import { requireAppOrigin } from '@/server/request-origin';
import { OperationError } from '@/server/entrypoint-policy';

test('reject account creation without invitation context before reading the database', async () => {
  const request = new Request(appOrigin + '/api/auth/sign-up/email', {
    method: 'POST',
    headers: { origin: appOrigin, host: appHost }
  });
  await assert.rejects(
    authEndpoint({ params: {}, body: { email: 'staff@example.test' }, query: {}, request }),
    (error) => error instanceof OperationError && error.status === 403
  );
});

function write(headers: Record<string, string>) {
  return new Request(appOrigin, { method: 'POST', headers });
}

test('workspace writes require the request marker, configured host, and exact origin', () => {
  const headers = { host: appHost, origin: appOrigin, 'X-ExpoOS-Request': '1' };
  assert.doesNotThrow(() => requireAppOrigin(write(headers)));
  assert.throws(() => requireAppOrigin(write({ ...headers, origin: 'https://example.invalid' })));
  assert.throws(() => requireAppOrigin(write({ ...headers, host: 'example.invalid' })));
  assert.throws(() => requireAppOrigin(write({ host: appHost, origin: appOrigin })));
});

test('event areas reflect both staff assignments and organization-wide admin access', () => {
  assert.deepEqual(eventAreasFor('OWNER', []), [
    'overview',
    'leads',
    'companies',
    'deliverables',
    'check-in',
    'attendees',
    'tickets'
  ]);
  assert.deepEqual(eventAreasFor('ADMIN', []), [
    'overview',
    'leads',
    'companies',
    'deliverables',
    'check-in',
    'attendees',
    'tickets'
  ]);
  assert.deepEqual(eventAreasFor('STAFF', []), []);
  assert.deepEqual(eventAreasFor('STAFF', ['CHECK_IN']), ['check-in', 'attendees']);
  assert.deepEqual(eventAreasFor('STAFF', ['SALES', 'CHECK_IN']), [
    'leads',
    'companies',
    'deliverables',
    'check-in',
    'attendees'
  ]);
  assert.equal(
    inviteSchema.safeParse({ role: 'OWNER', email: 'staff@example.test', grants: [] }).success,
    false
  );
});

test('invitation state preserves revocation and acceptance after expiry', () => {
  const past = new Date(0);
  assert.equal(invitationStatus({ revokedAt: past, acceptedAt: null, expiresAt: past }), 'revoked');
  assert.equal(
    invitationStatus({ revokedAt: null, acceptedAt: past, expiresAt: past }),
    'accepted'
  );
  assert.equal(invitationStatus({ revokedAt: null, acceptedAt: null, expiresAt: past }), 'expired');
});

test('workspace settings validate locales and complete event date ranges', () => {
  assert.equal(
    organizationSchema.safeParse({ name: 'Funded Expo', currency: 'INR', timezone: 'Asia/Kolkata' })
      .success,
    true
  );
  assert.equal(
    organizationSchema.safeParse({ name: 'Expo', currency: 'ZZZ', timezone: 'UTC' }).success,
    false
  );
  assert.equal(
    eventSchema.safeParse({ name: 'Expo', startDate: '2027-02-05', endDate: '2027-02-04' }).success,
    false
  );
  assert.equal(
    eventSchema.safeParse({ name: 'Expo', startDate: '2027-02-05', endDate: null }).success,
    false
  );
  assert.equal(
    eventSchema.safeParse({ name: 'Expo', startDate: '2027-02-30', endDate: '2027-03-01' }).success,
    false
  );
  assert.equal(
    eventSchema.safeParse({ name: 'Expo', startDate: null, endDate: null }).success,
    true
  );
});

function parseTimezone(timezone: string) {
  return organizationSchema.safeParse({ name: 'Expo', currency: 'USD', timezone });
}

test('current IANA timezone names are accepted and old spellings are converted', () => {
  for (const zone of ['Asia/Ho_Chi_Minh', 'Europe/Kyiv', 'Asia/Kathmandu', 'Asia/Kolkata', 'UTC'])
    assert.equal(parseTimezone(zone).success, true, zone);
  assert.equal(parseTimezone('Asia/Saigon').data?.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal(parseTimezone('Mars/Olympus').success, false);
});
