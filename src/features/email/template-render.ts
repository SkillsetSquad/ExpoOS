import 'server-only';

import { defaultTreeAdapter, html, parseFragment, type DefaultTreeAdapterTypes } from 'parse5';
import { appOrigin } from '@/features/auth/config';
import {
  emailTemplates,
  templateVariables,
  type TemplateDraft,
  type TemplateKind,
  type TemplateValues
} from './templates';

const formatting = new Set([
  'p',
  'h1',
  'h2',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a'
]);
const block = new Set(['p', 'h1', 'h2', 'blockquote', 'ul', 'ol', 'li']);
const variableExamples = new Map<string, string>(
  templateVariables.map(({ name, sample }) => [name, sample])
);
const variablePattern = /\{\{\s*([a-z][a-z0-9]*)\s*\}\}|\{\{|\}\}/gi;
const buttonStyle =
  'display:inline-block;background:#073f44;color:#ffffff;padding:12px 18px;border-radius:6px;font-weight:bold;text-decoration:none';
type Node = DefaultTreeAdapterTypes.ChildNode;

export class TemplateError extends Error {}

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function interpolate(value: string, values: ReadonlyMap<string, string>) {
  return value.replace(variablePattern, (match, name: string | undefined) => {
    if (!name) throw new TemplateError('Write placeholders as {{firstname}}.');
    const replacement = values.get(name.toLowerCase());
    if (replacement === undefined) throw new TemplateError('Unknown email variable ' + name + '.');
    return replacement;
  });
}

function singleLine(value: string) {
  return value.replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

function staticLink(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !/[{}\p{Cc}\s]/u.test(value))
      return url.href;
  } catch {
    // Report the same validation error for malformed links.
  }
  throw new TemplateError('Links must use an absolute HTTPS address. Place variables in text.');
}

function actionLink(kind: TemplateKind, value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid email action URL.');
  }
  if (
    url.origin !== appOrigin ||
    !emailTemplates[kind].actionPath ||
    url.pathname !== emailTemplates[kind].actionPath ||
    url.username ||
    url.password
  )
    throw new Error('Invalid email action URL.');
  return url.href;
}

type Rendered = { source: string; html: string; text: string };

function renderBody(draft: string, values?: ReadonlyMap<string, string>, link?: string) {
  if (Buffer.byteLength(draft, 'utf8') > 24_000)
    throw new TemplateError('The email body is too long.');
  let actions = 0;
  let hasText = false;
  const fragment = parseFragment(draft, {
    onParseError() {
      throw new TemplateError('Check the HTML source for invalid markup.');
    }
  });

  function render(node: Node, depth: number, insideLink = false): Rendered {
    if (depth > 20) throw new TemplateError('The email HTML has too many nested elements.');
    if (defaultTreeAdapter.isTextNode(node)) {
      const text = values ? interpolate(node.value, values) : node.value;
      hasText ||= Boolean(text.trim());
      return { source: escape(node.value), html: escape(text), text };
    }
    if (!defaultTreeAdapter.isElementNode(node) || node.namespaceURI !== html.NS.HTML)
      throw new TemplateError('Use the supported email HTML elements.');

    const { tagName: tag, attrs, childNodes } = node;
    const attribute = attrs.length === 1 ? attrs[0] : undefined;
    if (tag === 'div' && attribute?.name === 'data-email-action' && attribute.value === 'true') {
      if (depth !== 0 || !childNodes.every(defaultTreeAdapter.isTextNode))
        throw new TemplateError(
          'Place the action button between paragraphs and give it a text label.'
        );
      actions += 1;
      const original = childNodes.map((child) => child.value).join('');
      const label = singleLine(values ? interpolate(original, values) : original);
      if ((values && !label) || original.length > 120)
        throw new TemplateError('Use an action button label between 1 and 120 characters.');
      const content = escape(label);
      return {
        source: '<div data-email-action="true">' + escape(original) + '</div>',
        html: link
          ? '<p><a style="' + buttonStyle + '" href="' + escape(link) + '">' + content + '</a></p>'
          : '<p><span style="' + buttonStyle + '">' + content + '</span></p>',
        text: '\n\n' + label + (link ? ': ' + link : '') + '\n\n'
      };
    }
    if (!formatting.has(tag)) throw new TemplateError('Unsupported email element <' + tag + '>.');
    if (tag === 'a') {
      if (insideLink || attribute?.name !== 'href')
        throw new TemplateError('Each link must have one HTTPS address.');
    } else if (
      attrs.length &&
      !(tag === 'ol' && attribute?.name === 'start' && /^[1-9][0-9]{0,3}$/.test(attribute.value))
    ) {
      throw new TemplateError('Unsupported attributes on <' + tag + '>.');
    }
    if (tag === 'br') return { source: '<br>', html: '<br>', text: '\n' };
    const parts = childNodes.map((child) => render(child, depth + 1, insideLink || tag === 'a'));
    const children = {
      source: parts.map((item) => item.source).join(''),
      html: parts.map((item) => item.html).join(''),
      text: parts.map((item) => item.text).join('')
    };
    const close = '</' + tag + '>';
    if (tag === 'a' && attribute) {
      const href = staticLink(attribute.value);
      const open = '<a href="' + escape(href) + '">';
      return {
        source: open + children.source + close,
        html:
          link === undefined ? '<span>' + children.html + '</span>' : open + children.html + close,
        text: children.text + ' (' + href + ')'
      };
    }
    const open = '<' + tag + (attribute ? ' start="' + attribute.value + '"' : '') + '>';
    return {
      source: open + children.source + close,
      html: open + children.html + close,
      text: (tag === 'li' ? '• ' : '') + children.text + (block.has(tag) ? '\n' : '')
    };
  }
  const parts = fragment.childNodes.map((node) => render(node, 0));
  if (values && !hasText) throw new TemplateError('Enter the email body.');
  const source = parts.map((part) => part.source).join('');
  if (Buffer.byteLength(source, 'utf8') > 24_000)
    throw new TemplateError('The email body is too long after normalizing its HTML.');
  return {
    actions,
    source,
    html: parts.map((part) => part.html).join(''),
    text: parts
      .map((part) => part.text)
      .join('')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  };
}

/** Makes an unfinished HTML draft safe to load in the visual editor. */
export function normalizeTemplateSource(kind: TemplateKind, draft: string) {
  const { actions, source } = renderBody(draft);
  if (actions > Number(Boolean(emailTemplates[kind].actionPath)))
    throw new TemplateError('Remove the extra action buttons before switching to Visual.');
  return source;
}

export function renderTemplate(
  kind: TemplateKind,
  draft: TemplateDraft,
  delivery?: { values: TemplateValues; actionUrl?: string }
) {
  const subject = draft.subject.trim();
  if (!subject || subject.length > 200 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(draft.subject))
    throw new TemplateError('Enter a single-line subject of up to 200 characters.');
  const values = delivery ? new Map(Object.entries(delivery.values)) : variableExamples;
  const requiresAction = Boolean(emailTemplates[kind].actionPath);
  if (delivery && requiresAction !== Boolean(delivery.actionUrl))
    throw new Error('Email action URL does not match the template.');
  // An empty link is used only for real messages with no action. It keeps optional HTTPS links active.
  const link = delivery
    ? delivery.actionUrl
      ? actionLink(kind, delivery.actionUrl)
      : ''
    : undefined;
  const body = renderBody(draft.html, values, link);
  if (body.actions !== Number(requiresAction))
    throw new TemplateError(
      requiresAction
        ? 'Include exactly one action button.'
        : 'The SMTP test does not use an action button.'
    );
  const renderedSubject = Array.from(singleLine(interpolate(subject, values)))
    .slice(0, 300)
    .join('');
  const csp = delivery
    ? ''
    : '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">';
  return {
    draft: { subject, html: body.source },
    subject: renderedSubject,
    html:
      '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      csp +
      '</head><body style="margin:24px;font-family:Arial,sans-serif;color:#10282b">' +
      '<h1>ExpoOS</h1>' +
      body.html +
      '</body></html>',
    text: body.text
  };
}

export function recipientValues(
  email: string,
  name: string | undefined,
  organization: string
): TemplateValues {
  const fullName = name ? singleLine(name) : '';
  return {
    firstname: fullName.split(' ')[0] || 'there',
    fullname: fullName || 'there',
    recipientemail: singleLine(email),
    organizationname: singleLine(organization) || 'ExpoOS',
    appname: 'ExpoOS'
  };
}
