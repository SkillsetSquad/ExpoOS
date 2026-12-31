import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authEndpoint } from '@/features/auth/operations';
import { appOrigin, appHost } from '@/features/auth/config';
import { syncSubmittedFields } from '@/features/auth/submitted-fields';
import { authenticatorKey } from '@/features/profile/utils/form-schema';
import { OperationError, createEntrypoints } from '@/server/entrypoint-policy';
import { navGroups } from '@/config/nav-config';

test('reject unknown auth endpoints and cross-origin writes before touching the database', async () => {
  const post = (path: string, origin: string) =>
    authEndpoint({
      params: {},
      body: {},
      query: {},
      request: new Request(appOrigin + '/api/auth/' + path, {
        method: 'POST',
        headers: { origin, host: appHost }
      })
    });
  await assert.rejects(
    post('sign-up/email', 'https://example.invalid'),
    (e) => e instanceof OperationError && e.status === 403
  );
  await assert.rejects(
    post('other', appOrigin),
    (e) => e instanceof OperationError && e.status === 404
  );
});
test('anonymous visitors cannot use protected endpoints', async () => {
  const { defineRoute } = createEntrypoints(async () => ({ userId: null }));
  const route = defineRoute('signed-in', async () => ({ ok: true }));
  assert.equal((await route(new Request(appOrigin))).status, 401);
});
test('sync submitted autofill values without forwarding unknown fields', () => {
  const data = new FormData();
  data.set('email', 'user@example.test');
  data.set('extra', 'value');
  const values: Record<string, string> = {};
  syncSubmittedFields(data, (k, v) => {
    values[k] = v;
  });
  assert.deepEqual(values, { email: 'user@example.test' });
});
test('accept TOTP setup only and list the expected sidebar pages', () => {
  assert.equal(authenticatorKey('otpauth://totp/test?secret=ABC'), 'ABC');
  assert.throws(() => authenticatorKey('https://example.test/?secret=ABC'));
  assert.deepEqual(
    navGroups.flatMap((group) => group.items.map((item) => item.url)),
    [
      '/admin/dashboard/overview',
      '/admin/dashboard/leads',
      '/admin/dashboard/check-in',
      '/admin/dashboard/account'
    ]
  );
});
