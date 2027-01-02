'use client';

import { useEditor } from '@tiptap/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Field, FormMessage, FormSection } from '@/features/workspace/components/forms';
import { apiClient } from '@/lib/api-client';
import {
  emailTemplates,
  templateKinds,
  templateVariables,
  type TemplateKind,
  type TemplateView
} from './templates';
import { emailEditorExtensions, TemplateVisualEditor } from './template-visual-editor';

type Mode = 'visual' | 'html' | 'preview';
type Preview = {
  draft: Pick<TemplateView, 'html'>;
  subject: string;
  html: string;
  text: string;
};
const emailSettingsPath = '/admin/dashboard/organization#email';
const choices = templateKinds.map((value) => ({ value, label: emailTemplates[value].label }));
const modes = [
  { value: 'visual', label: 'Visual' },
  { value: 'html', label: 'HTML source' },
  { value: 'preview', label: 'Preview' }
] as const;

function write<T>(action: string, body: object) {
  return apiClient<T>('/workspace/email-template-' + action, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export function EmailTemplateEditor({ initial }: { initial: TemplateView[] }) {
  const [templates, setTemplates] = useState(initial);
  const [kind, setKind] = useState<TemplateKind>('invitation');
  const [busy, setBusy] = useState(false);
  const [switchTo, setSwitchTo] = useState<TemplateKind | 'settings' | null>(null);
  const [dirty, setDirty] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    function warnOnUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warnOnUnload);
    return () => window.removeEventListener('beforeunload', warnOnUnload);
  }, [dirty]);
  const saved = templates.find((template) => template.kind === kind)!;

  return (
    <div className='max-w-4xl space-y-4'>
      <Link
        className='text-muted-foreground text-sm underline'
        href={emailSettingsPath}
        onNavigate={(event) => {
          if (busy || dirty) event.preventDefault();
          if (dirty && !busy) setSwitchTo('settings');
        }}
      >
        Back to email settings
      </Link>
      <div className='max-w-sm'>
        <Field label='Email template'>
          <Select
            aria-label='Email template'
            options={choices}
            value={kind}
            disabled={busy}
            onValueChange={(value) => {
              const next = templateKinds.find((item) => item === value);
              if (!next || next === kind) return;
              if (dirty) setSwitchTo(next);
              else setKind(next);
            }}
          />
        </Field>
      </div>
      <TemplateEditor
        key={kind}
        saved={saved}
        onBusy={setBusy}
        onDirty={setDirty}
        onSaved={(next) => {
          setTemplates((current) => current.map((item) => (item.kind === next.kind ? next : item)));
        }}
      />
      {switchTo && (
        <ConfirmDialog
          title='Discard unsaved changes?'
          confirmLabel='Discard changes'
          onConfirm={() => {
            setDirty(false);
            setSwitchTo(null);
            if (switchTo === 'settings') router.push(emailSettingsPath);
            else setKind(switchTo);
          }}
          onCancel={() => setSwitchTo(null)}
        />
      )}
    </div>
  );
}

function TemplateEditor({
  saved,
  onDirty,
  onSaved,
  onBusy
}: {
  saved: TemplateView;
  onDirty: (dirty: boolean) => void;
  onSaved: (saved: TemplateView) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [subject, setSubject] = useState(saved.subject);
  const [html, setHtml] = useState(saved.html);
  const [mode, setMode] = useState<Mode>('visual');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<'save' | 'restore' | null>(null);
  const [password, setPassword] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const subjectInput = useRef<HTMLInputElement>(null);
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const target = useRef<'subject' | 'body'>('body');

  const editor = useEditor({
    extensions: emailEditorExtensions,
    immediatelyRender: false,
    content: saved.html,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': 'Email body', 'aria-multiline': 'true' },
      handlePaste(view, event) {
        if (!event.clipboardData?.getData('text/html')) return false;
        const text = event.clipboardData.getData('text/plain');
        if (text) view.pasteText(text);
        return true;
      }
    },
    onFocus: () => {
      target.current = 'body';
    },
    onUpdate: ({ editor }) => {
      setHtml(editor.getHTML());
      onDirty(true);
    }
  });

  function updateSubject(value: string) {
    setSubject(value);
    onDirty(true);
  }

  function updateHtml(value: string) {
    setHtml(value);
    onDirty(true);
  }

  function insertVariable(name: string) {
    const variable = '{{' + name + '}}';
    if (target.current === 'subject' || mode === 'html') {
      const element = target.current === 'subject' ? subjectInput.current : sourceInput.current;
      if (!element) return;
      const start = element.selectionStart ?? element.value.length;
      const end = element.selectionEnd ?? start;
      const value = element.value.slice(0, start) + variable + element.value.slice(end);
      if (target.current === 'subject') updateSubject(value);
      else updateHtml(value);
      requestAnimationFrame(() => {
        element.focus();
        element.setSelectionRange(start + variable.length, start + variable.length);
      });
      return;
    }
    editor?.chain().focus().insertContent({ type: 'text', text: variable }).run();
  }

  async function changeMode(next: Mode) {
    if (next === mode || busy) return;
    target.current = 'body';
    if (next === 'html' || (mode === 'preview' && next === 'visual')) {
      setMode(next);
      return;
    }
    setBusy(true);
    onBusy(true);
    setError('');
    setMessage('');
    try {
      if (next === 'visual') {
        const source = await write<{ html: string }>('visual', { kind: saved.kind, html });
        editor?.commands.setContent(source.html, { emitUpdate: false });
        setHtml(source.html);
      } else {
        const result = await write<Preview>('preview', { kind: saved.kind, subject, html });
        // Use only validated HTML when returning to the visual editor.
        editor?.commands.setContent(result.draft.html, { emitUpdate: false });
        setPreview(result);
      }
      setMode(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not preview this template.');
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  async function store() {
    if (!pending || busy) return;
    const action = pending;
    setPending(null);
    setPassword('');
    setBusy(true);
    onBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await write<TemplateView>(action, {
        kind: saved.kind,
        revision: saved.revision,
        currentPassword: password,
        ...(action === 'save' ? { subject, html } : {})
      });
      onSaved(next);
      onDirty(false);
      setSubject(next.subject);
      setHtml(next.html);
      setPreview(null);
      setMode('visual');
      editor?.commands.setContent(next.html, { emitUpdate: false });
      setMessage(action === 'restore' ? 'Default template restored.' : 'Email template saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this template.');
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  function setVisualLink() {
    if (!editor || link === null) return;
    try {
      const url = new URL(link);
      if (url.protocol !== 'https:' || url.username || url.password || /[{}\p{Cc}\s]/u.test(link))
        throw new Error('Invalid link');
      editor.chain().focus().extendMarkRange('link').setLink({ href: url.href }).run();
      setLink(null);
      setError('');
    } catch {
      setLink(null);
      setError('Enter an absolute HTTPS address.');
    }
  }

  return (
    <FormSection title={emailTemplates[saved.kind].label}>
      <fieldset disabled={busy} className='space-y-4'>
        <Field label='Subject'>
          <Input
            ref={subjectInput}
            value={subject}
            readOnly={mode === 'preview'}
            maxLength={200}
            onFocus={() => {
              target.current = 'subject';
            }}
            onChange={(event) => updateSubject(event.target.value)}
          />
        </Field>
        <div className='flex flex-wrap gap-2' role='group' aria-label='Template views'>
          {modes.map(({ value, label }) => (
            <Button
              key={value}
              type='button'
              variant={mode === value ? 'secondary' : 'outline'}
              aria-pressed={mode === value}
              onClick={() => void changeMode(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        {mode !== 'preview' && (
          <div className='space-y-2'>
            <p className='text-muted-foreground text-sm'>
              Insert a variable in the subject or body. Missing names appear as “there.”
            </p>
            <div
              className='flex flex-wrap gap-2'
              role='group'
              aria-label='Insert an email variable'
            >
              {templateVariables.map(({ name, label }) => (
                <Button
                  key={name}
                  type='button'
                  variant='outline'
                  title={label}
                  onClick={() => insertVariable(name)}
                >
                  {'{{' + name + '}}'}
                </Button>
              ))}
            </div>
          </div>
        )}
        {mode === 'visual' && editor && (
          <div inert={busy}>
            <TemplateVisualEditor
              editor={editor}
              actionLabel={emailTemplates[saved.kind].actionLabel}
              openLink={() => setLink(String(editor.getAttributes('link').href ?? ''))}
            />
          </div>
        )}
        {mode === 'html' && (
          <Field
            label='HTML source'
            hint={
              emailTemplates[saved.kind].actionLabel
                ? 'Use <div data-email-action="true">Button label</div> on its own to place the ExpoOS action button.'
                : undefined
            }
          >
            <textarea
              ref={sourceInput}
              value={html}
              maxLength={24_000}
              onFocus={() => {
                target.current = 'body';
              }}
              onChange={(event) => updateHtml(event.target.value)}
              className='border-input bg-background min-h-64 w-full rounded-md border p-3 font-mono text-sm'
            />
          </Field>
        )}
        {mode === 'preview' && preview && (
          <div className='space-y-3'>
            <p className='text-muted-foreground text-sm'>Preview with sample recipient details.</p>
            <p className='text-sm font-semibold'>{preview.subject}</p>
            <iframe
              title='Email preview'
              sandbox=''
              srcDoc={preview.html}
              className='border-input h-80 w-full rounded-md border bg-white'
            />
            <details className='text-sm'>
              <summary className='cursor-pointer'>Plain text</summary>
              <pre className='mt-2 whitespace-pre-wrap'>{preview.text}</pre>
            </details>
          </div>
        )}
        <div className='flex flex-wrap gap-2'>
          <Button type='button' onClick={() => setPending('save')}>
            Save template
          </Button>
          {(saved.custom || subject !== saved.subject || html !== saved.html) && (
            <Button type='button' variant='outline' onClick={() => setPending('restore')}>
              Restore default
            </Button>
          )}
        </div>
      </fieldset>
      {error ? (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      ) : (
        <FormMessage>{message}</FormMessage>
      )}
      {pending && (
        <ConfirmDialog
          title={pending === 'save' ? 'Save email template?' : 'Restore the default template?'}
          confirmLabel={pending === 'save' ? 'Save template' : 'Restore default'}
          description='This change applies to future emails.'
          confirmDisabled={!password}
          onConfirm={() => void store()}
          onCancel={() => {
            setPending(null);
            setPassword('');
          }}
        >
          {() => (
            <Field label='Current ExpoOS password'>
              <Input
                type='password'
                autoComplete='current-password'
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
          )}
        </ConfirmDialog>
      )}
      {link !== null && (
        <ConfirmDialog
          title='Email link'
          confirmLabel='Set link'
          confirmDisabled={!link.trim()}
          onConfirm={setVisualLink}
          onCancel={() => setLink(null)}
        >
          {() => (
            <div className='space-y-3'>
              <Field label='HTTPS address'>
                <Input value={link} type='url' onChange={(event) => setLink(event.target.value)} />
              </Field>
              <Button
                type='button'
                variant='outline'
                onClick={() => {
                  editor?.chain().focus().extendMarkRange('link').unsetLink().run();
                  setLink(null);
                }}
              >
                Remove link
              </Button>
            </div>
          )}
        </ConfirmDialog>
      )}
    </FormSection>
  );
}
