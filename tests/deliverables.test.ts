import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasCompletedCount,
  reconcileProgress,
  requestForFile
} from '@/features/deliverables/board-state';

test('blank progress cannot be saved but an explicit zero can', () => {
  assert.equal(hasCompletedCount(''), false);
  assert.equal(hasCompletedCount('  '), false);
  assert.equal(hasCompletedCount('0'), true);
});

test('evidence refresh preserves a progress draft and concurrent progress conflicts', () => {
  const base = { completed: '2', status: 'IN_PROGRESS' };
  const draft = { completed: '3', status: 'IN_PROGRESS' };
  assert.deepEqual(reconcileProgress(base, draft, base), { changed: false, conflict: false });
  assert.deepEqual(reconcileProgress(base, draft, { completed: '4', status: 'COMPLETED' }), {
    changed: true,
    conflict: true
  });
  assert.deepEqual(reconcileProgress(base, base, { completed: '4', status: 'COMPLETED' }), {
    changed: true,
    conflict: false
  });
});

test('an upload retry keeps its request ID only for the same file fingerprint', () => {
  const first = requestForFile(null, 'one', () => 'first');
  assert.deepEqual(
    requestForFile(first, 'one', () => 'unused'),
    first
  );
  assert.deepEqual(
    requestForFile(first, 'two', () => 'second'),
    { fingerprint: 'two', id: 'second' }
  );
});
