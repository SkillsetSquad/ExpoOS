import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compile,
  defaultDefinition,
  definition,
  evaluate,
  type FormField
} from '@/features/forms/definition';

const field = (type: FormField['type'], extra: Partial<FormField> = {}): FormField => ({
  key: 'field',
  section: 'questions',
  label: 'Answer',
  type,
  required: true,
  filterable: false,
  ...extra
});

test('the form graph checks dependency types and cycles and discards hidden branches', () => {
  const source = field('number', { key: 'count', required: false });
  const dependent = field('shortText', { when: { field: 'count', op: 'gt', value: 2 } });
  const draft = { ...defaultDefinition(), fields: [dependent, source] };
  const graph = compile(draft);
  assert.deepEqual(graph.issues, []);
  assert.deepEqual(
    graph.ordered.map(({ key }) => key),
    ['count', 'field']
  );
  assert.deepEqual(evaluate(graph.ordered, { field: 'discard' }, true).issues, []);
  assert.match(evaluate(graph.ordered, { count: 3 }, true).issues[0]!.message, /required/);
  assert.match(
    compile({
      ...draft,
      fields: [{ ...dependent, when: { field: 'count', op: 'gt', value: '2' } }, source]
    }).issues[0]!.message,
    /invalid visibility rule/
  );
  assert.ok(
    compile({
      ...draft,
      fields: [dependent, { ...source, when: { field: 'field', op: 'present' } }]
    }).issues.some(({ message }) => /circular/.test(message))
  );
  assert.equal(
    definition.safeParse({ ...draft, fields: [{ ...source, key: 'constructor' }] }).success,
    false
  );
});

test('typed answers enforce field formats, options and the upload gate', () => {
  const options = [
    { key: 'first', label: 'First' },
    { key: 'second', label: 'Second' }
  ];
  const cases: [FormField, unknown, unknown][] = [
    [field('shortText', { validation: { minLength: 2 } }), 'abc', 'a'],
    [field('longText'), 'Details\nMore', 3],
    [field('email'), 'person@example.test', 'invalid@'],
    [field('phone'), '+91 12345 67890', 'abc'],
    [field('number', { validation: { min: 0, max: 2 } }), 1.5, '1.5'],
    [field('dropdown', { options }), 'first', 'First'],
    [field('radio', { options }), 'second', 'unknown'],
    [field('multiSelect', { options }), ['first', 'second'], ['first', 'first']],
    [field('checkbox'), true, false],
    [field('date'), '2028-02-29', '2027-02-29'],
    [field('url'), 'https://example.test', 'javascript:alert(1)']
  ];
  for (const [question, good, bad] of cases) {
    const graph = compile({ ...defaultDefinition(), fields: [question] });
    assert.deepEqual(graph.issues, [], question.type);
    assert.equal(
      evaluate(graph.ordered, { field: good } as never, true).issues.length,
      0,
      question.type
    );
    assert.equal(
      evaluate(graph.ordered, { field: bad } as never, true).issues.length,
      1,
      question.type
    );
  }
  const hidden = field('hidden', { hiddenValue: 'server', required: false });
  assert.equal(evaluate([hidden], { field: 'tampered' }, true).accepted.field, 'server');
  assert.match(
    compile({ ...defaultDefinition(), fields: [field('upload')] }).issues[0]!.message,
    /scanner/
  );
});
