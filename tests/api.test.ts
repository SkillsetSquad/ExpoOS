// The reference pages are generated from these definitions, so gaps here are gaps in the docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { curlExample } from '@/features/api/examples';
import { openApiDocument } from '@/features/api/openapi';
import { documentedGroups, isPublicGroup, keyedGroups, matchRoutes } from '@/features/api/registry';
import { grants } from '@/features/api/scopes';

const operations = keyedGroups.flatMap((group) => group.operations);
const slug = /^[a-z]+(-[a-z]+)*$/;

test('every endpoint is documented completely', () => {
  assert.equal(new Set(documentedGroups.map((group) => group.id)).size, documentedGroups.length);
  for (const group of documentedGroups) {
    assert.match(group.id, slug);
    assert.ok(group.title && group.description, group.id);
    const ids = group.operations.map((operation) => operation.id);
    assert.equal(new Set(ids).size, ids.length, group.id);
    for (const operation of group.operations) {
      const name = group.id + '/' + operation.id;
      assert.match(operation.id, slug, name);
      assert.ok(operation.title && operation.summary && operation.response, name);
      assert.equal(
        operation.access === 'read',
        operation.method === 'GET' || name === 'forms/preview-form',
        name
      );
      for (const part of ['query', 'body'] as const) {
        const params = operation[part] ?? [];
        assert.ok(
          params.every((param) => param.description),
          name
        );
        const example = Object.keys(operation.example?.[part] ?? {});
        for (const field of example)
          assert.ok(
            params.some((param) => param.name === field),
            name + ' example sends unknown ' + field
          );
        if (operation.example && !operation.multipart)
          for (const param of params.filter((item) => item.required))
            assert.ok(example.includes(param.name), name + ' example omits ' + param.name);
      }
      if (!operation.multipart && operation.body?.some((param) => param.required))
        assert.ok(operation.example?.body, name + ' needs an example body');
    }
  }
});

test('each method and path is defined once and listed in openapi.json', () => {
  const routes = operations.map((operation) => operation.method + ' ' + operation.path);
  assert.equal(new Set(routes).size, routes.length);
  const document = openApiDocument();
  const listed = Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => method.toUpperCase() + ' ' + path)
  );
  assert.deepEqual(listed.toSorted(), routes.toSorted());
});

test('a fixed path segment wins over a placeholder', () => {
  const get = matchRoutes(['attendees', 'export']).find(
    (route) => route.operation.method === 'GET'
  );
  assert.equal(get?.operation.id, 'export-attendees');
  assert.deepEqual(matchRoutes(['nothing']), []);
});

test('write access includes read access, and nothing else', () => {
  assert.ok(grants(['events:write'], 'events', 'read'));
  assert.ok(!grants(['events:read'], 'events', 'write'));
  assert.ok(!grants(['events:write'], 'attendees', 'read'));
});

test('every curl example can be pasted into a shell', () => {
  for (const group of documentedGroups)
    for (const operation of group.operations) {
      const command = curlExample(operation, isPublicGroup(group));
      // `bash -n` only parses. An unquoted <placeholder> would be read as a redirect.
      execFileSync('bash', ['-n'], { input: command });
      assert.doesNotMatch(command, /=<|\{\w+\}|undefined/, group.id + '/' + operation.id);
    }
});
