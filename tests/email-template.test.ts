import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appOrigin } from '@/features/auth/config';
import {
  normalizeTemplateSource,
  recipientValues,
  renderTemplate,
  TemplateError
} from '@/features/email/template-render';
import { emailTemplates, templateKinds } from '@/features/email/templates';

test('each default template previews with sample data and no active links', () => {
  for (const kind of templateKinds) {
    const preview = renderTemplate(kind, emailTemplates[kind]);
    assert.equal(preview.subject, emailTemplates[kind].subject);
    assert.ok(preview.html.includes('default-src'));
    assert.ok(!preview.html.includes('href='));
  }
});

test('template variables produce escaped HTML, plain text and a header-safe subject', () => {
  const recipient = recipientValues(
    'jamie@example.test',
    'Jamie <script>\r\nHeader',
    'Example & Events'
  );
  const draft = {
    subject: '{{FULLNAME}} at {{organizationname}}',
    html: '<p>Hi {{firstname}} &amp; {{organizationname}}</p><div data-email-action="true">Continue</div>'
  };
  const target = appOrigin + '/invite#fixture';
  const message = renderTemplate('invitation', draft, { values: recipient, actionUrl: target });
  assert.equal(message.subject, 'Jamie <script> Header at Example & Events');
  assert.ok(message.html.includes('Hi Jamie &amp; Example &amp; Events'));
  assert.match(message.text, /Hi Jamie & Example & Events/);
  assert.ok(message.text.includes(target));
  assert.ok(message.html.includes('href="' + target + '"'));
  assert.ok(!message.html.includes('<script>'));
  assert.equal(recipientValues('test@example.test', undefined, '').firstname, 'there');
});

test('invalid template markup and misplaced variables are rejected', () => {
  const subject = 'Subject';
  for (const html of [
    '<script>bad</script><p>Hello</p>',
    '<p onclick="bad()">Hello</p>',
    '<p><img src="https://example.test/pixel"></p>',
    '<p style="background:url(https://example.test)">Hello</p>',
    '<p><a href="javascript:alert(1)">Hello</a></p>',
    '<p><a href="https://example.test/{{firstname}}">Hello</a></p>',
    '<p><a href="//example.test/">Hello</a></p>',
    '<p>{{unknown}}</p>',
    '<p>{{firstname</p>',
    '<div data-email-action="true">Unexpected</div><p>Hello</p>'
  ])
    assert.throws(() => renderTemplate('smtp-test', { subject, html }), TemplateError);
  assert.throws(
    () => renderTemplate('smtp-test', { subject: 'Subject\r\nHeader', html: '<p>Hello</p>' }),
    TemplateError
  );
  assert.throws(
    () => renderTemplate('invitation', { subject, html: '<p>Hello</p>' }),
    /exactly one/
  );
  assert.throws(
    () =>
      renderTemplate('invitation', {
        subject,
        html: '<div data-email-action="true">One</div><div data-email-action="true">Two</div><p>Hello</p>'
      }),
    /exactly one/
  );
  assert.throws(
    () =>
      renderTemplate('verification', emailTemplates.verification, {
        actionUrl: 'https://external.example/api/auth/verify-email?token=example',
        values: recipientValues('test@example.test', undefined, '')
      }),
    /Invalid email action URL/
  );
});

test('an incomplete HTML draft can return to Visual while preview and delivery stay strict', () => {
  assert.equal(normalizeTemplateSource('invitation', ''), '');
  const draft = '<p>Hello {{firstnam</p>';
  assert.equal(normalizeTemplateSource('invitation', draft), draft);
  assert.throws(
    () => renderTemplate('invitation', { subject: 'Hello', html: draft }),
    TemplateError
  );
  assert.throws(
    () => normalizeTemplateSource('invitation', '<p><img src="https://example.test/image"></p>'),
    TemplateError
  );
  assert.throws(
    () => normalizeTemplateSource('smtp-test', '<div data-email-action="true">Continue</div>'),
    TemplateError
  );
});
