import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authEndpoint } from '@/features/auth/operations';
import { appOrigin, appHost } from '@/features/auth/config';
import { syncSubmittedFields } from '@/features/auth/submitted-fields';
import { authenticatorKey } from '@/features/profile/utils/form-schema';
import { OperationError, createEntrypoints } from '@/server/entrypoint-policy';
import { navGroups } from '@/config/nav-config';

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

test('reject unknown auth endpoints and cross-origin writes before touching the database', async () => {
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
      '/admin/dashboard/companies',
      '/admin/dashboard/deliverables',
      '/admin/dashboard/check-in',
      '/admin/dashboard/tickets',
      '/admin/dashboard/attendees',
      '/admin/dashboard/account'
    ]
  );
});

test('uploads require a signed-in same-origin request and keep the JSON size limit separate', async () => {
  const { defineRoute } = createEntrypoints(async () => ({ userId: 'member' }));
  const upload = defineRoute(
    'signed-in',
    async ({ body }) => ({ parsed: body instanceof FormData }),
    'multipart'
  );
  const json = defineRoute('signed-in', async () => ({ ok: true }));
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(70000)]), 'image.png');
  const headers = { 'X-ExpoOS-Request': '1' };
  const send = (body: BodyInit, extra = {}) =>
    new Request(appOrigin + '/api/events/example/logo', {
      method: 'POST',
      headers: { ...headers, ...extra },
      body
    });
  assert.equal((await upload(send(form, { 'Sec-Fetch-Site': 'cross-site' }))).status, 403);
  assert.equal((await upload(send(form, { 'Content-Length': '6000000' }))).status, 413);
  const wrongJson = await json(send(form));
  assert.equal(wrongJson.status, 415);
  assert.deepEqual(await wrongJson.json(), { error: 'Expected an application/json request body' });
  const wrongUpload = await upload(send('{}', { 'Content-Type': 'application/json' }));
  assert.equal(wrongUpload.status, 415);
  assert.deepEqual(await wrongUpload.json(), {
    error: 'Expected a multipart/form-data request body'
  });
  assert.equal(
    (await json(send(JSON.stringify('a'.repeat(70000)), { 'Content-Type': 'application/json' })))
      .status,
    413
  );
  assert.deepEqual(await (await upload(send(form))).json(), { parsed: true });
});

const jsonOfSize = (size: number) =>
  new Request(appOrigin + '/api/events/example/attendees/register', {
    method: 'POST',
    headers: { 'X-ExpoOS-Request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify('a'.repeat(size))
  });

test('a route can accept bounded larger JSON without changing the default limit', async () => {
  const { defineRoute } = createEntrypoints(async () => ({ userId: 'member' }));
  const route = defineRoute(
    'signed-in',
    async () => ({ ok: true }),
    'json',
    undefined,
    1024 * 1024
  );
  assert.equal((await route(jsonOfSize(150000))).status, 200);
  assert.equal((await route(jsonOfSize(1024 * 1024))).status, 413);
});
