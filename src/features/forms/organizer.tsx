'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Field } from '@/features/workspace/components/forms';
import { eventPath } from '@/features/workspace/model';
import { ErrorText, message } from '@/features/tickets/ui-shared';
import { apiClient } from '@/lib/api-client';
import { compile, evaluate, type Definition, type Values } from './definition';
import { FormEditor } from './editor';
import { VersionHistory, type History } from './history';
import { FormRenderer } from './renderer';
import type { getForm, listForms } from './service';

type Form = Awaited<ReturnType<typeof getForm>>;
type FormPage = Awaited<ReturnType<typeof listForms>>;
type Action = 'publish' | 'withdraw' | 'archive';
const none = '_';

export function FormsOrganizer({
  event,
  tickets,
  initialForms,
  templates
}: {
  event: { id: string; name: string };
  tickets: { id: string; name: string }[];
  initialForms: FormPage;
  templates: FormPage | null;
}) {
  const [showTemplates, setShowTemplates] = useState(false);
  const [forms, setForms] = useState(initialForms);
  const [templateList, setTemplateList] = useState(templates);
  const [title, setTitle] = useState('');
  const [templateId, setTemplateId] = useState(none);
  const [open, setOpen] = useState<Form | null>(null);
  const [draft, setDraft] = useState<Definition | null>(null);
  const [preview, setPreview] = useState(false);
  const [previewHistory, setPreviewHistory] = useState<History['items'][number] | null>(null);
  const [values, setValues] = useState<Values>({});
  const [checkPreview, setCheckPreview] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const [ticket, setTicket] = useState(none);
  const [action, setAction] = useState<Action | null>(null);
  const [withdrawId, setWithdrawId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const retry = useRef<{ fingerprint: string; requestId: string } | null>(null);
  const scope = showTemplates ? 'templates' : event.id;
  const page = showTemplates ? templateList! : forms;
  const dirty = draft && open && JSON.stringify(draft) !== JSON.stringify(open.definition);

  const path = (op: string, args: Record<string, string> = {}) =>
    '/registration-forms/' + scope + '/' + op + '?' + new URLSearchParams(args);

  async function loadList(after?: string) {
    const next = await apiClient<FormPage>(path('list', after ? { after } : {}));
    const set = showTemplates ? setTemplateList : setForms;
    set((current: FormPage | null) =>
      after && current ? { ...next, items: [...current.items, ...next.items] } : next
    );
  }

  async function loadHistory(id: string, after?: string) {
    const next = await apiClient<History>(path('versions', { id, ...(after ? { after } : {}) }));
    setHistory((current) =>
      after && current ? { ...next, items: [...current.items, ...next.items] } : next
    );
  }

  function pick(form: Form) {
    setOpen(form);
    setDraft(form.definition);
    setPreview(false);
    setPreviewHistory(null);
    setValues({});
    setCheckPreview(false);
    setHistory(null);
  }

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (error) {
      setError(message(error, 'Could not complete the form action.'));
    } finally {
      setBusy(false);
    }
  }

  async function command<T>(op: string, data: object, id?: string) {
    const url = path(op, id ? { id } : {});
    const fingerprint = JSON.stringify([url, data]);
    if (retry.current?.fingerprint !== fingerprint)
      retry.current = { fingerprint, requestId: crypto.randomUUID() };
    const result = await apiClient<T>(url, {
      method: 'POST',
      body: JSON.stringify({ ...data, requestId: retry.current.requestId })
    });
    retry.current = null;
    return result;
  }

  function edit(id: string) {
    return run(async () => {
      pick(await apiClient<Form>(path('get', { id })));
      if (!showTemplates) await loadHistory(id);
    });
  }

  function create(duplicate: boolean) {
    return run(async () => {
      const data =
        duplicate && open
          ? { title: title.trim(), revision: open.revision }
          : {
              title: title.trim(),
              ...(!showTemplates && templateId !== none ? { templateId } : {})
            };
      const form = await command<Form>(
        duplicate ? 'duplicate' : 'create',
        data,
        duplicate ? open?.id : undefined
      );
      pick(form);
      setTitle('');
      setTemplateId(none);
      await loadList();
    });
  }

  function save() {
    if (!open || !draft) return;
    void run(async () => {
      const form = await command<Form>(
        'draft',
        { definition: draft, revision: open.revision },
        open.id
      );
      setOpen(form);
      setDraft(form.definition);
      setNotice('Draft saved.');
      await loadList();
    });
  }

  function confirm() {
    if (!open || !action) return;
    const op = action;
    setAction(null);
    return run(async () => {
      const details =
        op === 'publish'
          ? ticket !== none
            ? { ticketTypeId: ticket }
            : {}
          : { reason: reason.trim(), ...(op === 'withdraw' ? { versionId: withdrawId } : {}) };
      await command(op, { ...details, revision: open.revision }, open.id);
      const next = await apiClient<Form>(path('get', { id: open.id }));
      setOpen(next);
      setDraft(next.definition);
      await loadList();
      if (!showTemplates) await loadHistory(open.id);
      setNotice(
        op === 'publish'
          ? 'Form published.'
          : op === 'withdraw'
            ? 'Publication withdrawn.'
            : 'Form archived.'
      );
    });
  }

  const display = previewHistory?.definition ?? draft;
  const graph = display ? compile(display) : null;
  const issues = graph
    ? [...graph.issues, ...evaluate(graph.ordered, values, checkPreview).issues]
    : [];
  return (
    <PageShell
      title={showTemplates ? 'Form templates' : event.name + ' — Registration forms'}
      actions={
        <Link
          className='text-primary inline-flex min-h-11 items-center text-sm underline'
          href={eventPath(event.id, 'tickets')}
        >
          Back to tickets
        </Link>
      }
    >
      {templates && (
        <div className='flex gap-2'>
          {[false, true].map((mode) => (
            <Button
              key={String(mode)}
              variant={showTemplates === mode ? 'secondary' : 'outline'}
              disabled={busy || !!dirty}
              onClick={() => {
                setShowTemplates(mode);
                setOpen(null);
                setDraft(null);
                setHistory(null);
                setTemplateId(none);
                setNotice('');
                setError('');
              }}
            >
              {mode ? 'Organization templates' : 'Event forms'}
            </Button>
          ))}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      {notice && (
        <p role='status' className='text-success text-sm'>
          {notice}
        </p>
      )}
      <div className='grid items-start gap-4 lg:grid-cols-[minmax(230px,1fr)_minmax(0,3fr)]'>
        <aside className='space-y-3 rounded-xl border p-3'>
          <h2 className='text-base font-semibold'>{showTemplates ? 'Templates' : 'Forms'}</h2>
          {page.items.length === 0 && (
            <p className='text-muted-foreground text-sm'>No forms yet.</p>
          )}
          {page.items.map((form) => (
            <Button
              key={form.id}
              variant={open?.id === form.id ? 'secondary' : 'ghost'}
              className='h-auto min-h-11 w-full justify-start whitespace-normal text-left'
              disabled={busy || !!dirty}
              onClick={() => void edit(form.id)}
            >
              {form.title}
              {form.archived ? ' (archived)' : form.bindings.length ? ' (published)' : ''}
            </Button>
          ))}
          {page.nextCursor && (
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => void run(() => loadList(page.nextCursor!))}
            >
              More forms
            </Button>
          )}
          <Field label={showTemplates ? 'New template title' : 'New form title'}>
            <Input
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          {!showTemplates && templateList && templateList.items.some((item) => !item.archived) && (
            <Field label='Start from template'>
              <SearchSelect
                searchLabel='Search templates'
                value={templateId}
                onValueChange={setTemplateId}
                options={[
                  { value: none, label: 'Blank form' },
                  ...templateList.items
                    .filter((item) => !item.archived)
                    .map(({ id, title }) => ({ value: id, label: title }))
                ]}
              />
            </Field>
          )}
          <div className='flex flex-wrap gap-2'>
            <Button disabled={busy || !title.trim() || !!dirty} onClick={() => void create(false)}>
              {showTemplates ? 'Create template' : 'Create form'}
            </Button>
            {open && (
              <Button
                variant='outline'
                disabled={busy || !title.trim() || !!dirty}
                onClick={() => void create(true)}
              >
                Duplicate selected
              </Button>
            )}
          </div>
        </aside>
        {open && draft && (
          <div className='min-w-0 space-y-4 rounded-xl border p-3 sm:p-4'>
            <div className='flex flex-wrap items-center gap-2'>
              {!open.archived && (
                <Button disabled={busy || !dirty} onClick={save}>
                  Save draft
                </Button>
              )}
              {dirty && (
                <Button variant='ghost' disabled={busy} onClick={() => setDraft(open.definition)}>
                  Discard edits
                </Button>
              )}
              <Button
                variant='outline'
                onClick={() => {
                  setPreview(!preview);
                  setPreviewHistory(null);
                  setValues({});
                  setCheckPreview(false);
                }}
              >
                {preview ? 'Back to draft' : 'Preview draft'}
              </Button>
              {!open.archived && (
                <Button
                  variant='ghost'
                  disabled={busy || !!dirty}
                  onClick={() => {
                    setReason('');
                    setAction('archive');
                  }}
                >
                  Archive
                </Button>
              )}
            </div>
            {preview && display ? (
              <div className='max-w-lg space-y-3'>
                {previewHistory && (
                  <h2 className='text-base font-semibold'>Version {previewHistory.version}</h2>
                )}
                <FormRenderer
                  key={previewHistory?.id ?? 'draft'}
                  definition={display}
                  values={values}
                  onChange={setValues}
                />
                <Button variant='outline' onClick={() => setCheckPreview(true)}>
                  Check answers
                </Button>
                {issues.map(({ key, message }, index) => (
                  <ErrorText key={key + index}>{message}</ErrorText>
                ))}
                {checkPreview && !issues.length && (
                  <p role='status' className='text-success text-sm'>
                    Answers are valid.
                  </p>
                )}
              </div>
            ) : (
              !open.archived && <FormEditor draft={draft} onChange={setDraft} />
            )}
            {!showTemplates && !open.archived && (
              <div className='flex flex-wrap items-end gap-2 rounded-xl border p-3'>
                <div className='min-w-0 flex-1'>
                  <Field label='Publish for'>
                    <SearchSelect
                      searchLabel='Search tickets'
                      value={ticket}
                      onValueChange={setTicket}
                      options={[
                        { value: none, label: 'All tickets in this event' },
                        ...tickets.map(({ id, name }) => ({ value: id, label: name }))
                      ]}
                    />
                  </Field>
                </div>
                <Button
                  disabled={busy || !!dirty || !draft.fields.length}
                  onClick={() => setAction('publish')}
                >
                  Publish saved draft
                </Button>
              </div>
            )}
            {history && (
              <VersionHistory
                history={history}
                tickets={tickets}
                busy={busy}
                dirty={!!dirty}
                onPreview={(version) => {
                  setPreview(true);
                  setPreviewHistory(version);
                  setValues({});
                  setCheckPreview(false);
                }}
                onWithdraw={(versionId) => {
                  setWithdrawId(versionId);
                  setReason('');
                  setAction('withdraw');
                }}
                onMore={(after) => void run(() => loadHistory(open.id, after))}
              />
            )}
          </div>
        )}
      </div>
      {action && (
        <ConfirmDialog
          title={
            action === 'publish'
              ? 'Publish registration questions?'
              : action === 'archive'
                ? 'Archive this form?'
                : 'Withdraw this publication?'
          }
          description={
            action === 'publish'
              ? 'New reservations will use this version for the selected scope.'
              : action === 'archive'
                ? 'New reservations will stop receiving this form.'
                : 'This releases active reservations using this version. Existing submissions retain their history.'
          }
          confirmLabel={
            action === 'publish' ? 'Publish' : action === 'archive' ? 'Archive' : 'Withdraw'
          }
          confirmDisabled={busy || (action !== 'publish' && !reason.trim())}
          onConfirm={() => void confirm()}
          onCancel={() => setAction(null)}
        >
          {action === 'publish'
            ? undefined
            : () => (
                <Field label='Reason'>
                  <Input
                    value={reason}
                    maxLength={160}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
              )}
        </ConfirmDialog>
      )}
    </PageShell>
  );
}
