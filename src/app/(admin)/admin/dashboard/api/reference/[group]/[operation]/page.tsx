import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageShell } from '@/components/layout/page-shell';
import { CodeBlock } from '@/features/api/components/code-block';
import { MethodBadge } from '@/features/api/components/method-badge';
import { referencePath, SectionNav } from '@/features/api/components/section-nav';
import { apiUrl, reachOf, type Param } from '@/features/api/define';
import { curlExample } from '@/features/api/examples';
import { findDocs, isPublicGroup } from '@/features/api/registry';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { panelClass } from '@/features/workspace/components/form-styles';

type Props = { params: Promise<{ group: string; operation: string }> };

export async function generateMetadata({ params }: Props) {
  const { group, operation } = await params;
  return { title: findDocs(group, operation)?.operation.title ?? 'API reference' };
}

const reachText = {
  any: 'Any key. Results are limited to the key’s events.',
  event: 'A key for all events, or one that includes this event.',
  'all-events': 'A key for all events.'
};

function Parameters({ title, params }: { title: string; params?: Param[] }) {
  if (!params?.length) return null;
  return (
    <section className={panelClass}>
      <h2 className='text-base font-semibold'>{title}</h2>
      <dl className='divide-y text-sm'>
        {params.map((param) => (
          <div key={param.name} className='grid gap-1 py-2 sm:grid-cols-[14rem_1fr] sm:gap-3'>
            <dt>
              <code className='font-semibold break-all'>{param.name}</code>{' '}
              <span className='text-muted-foreground text-xs'>
                {param.type}
                {param.required ? ' · required' : ''}
              </span>
            </dt>
            <dd className='text-muted-foreground'>{param.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default async function OperationPage({ params }: Props) {
  await requireWorkspaceManager();
  const ids = await params;
  const docs = findDocs(ids.group, ids.operation);
  if (!docs) notFound();
  const { group, operation } = docs;
  const open = isPublicGroup(group);
  const pathParams = [...operation.path.matchAll(/\{(\w+)\}/g)].map(([, name]): Param => {
    const subject = name!.replace(/Id$/, '');
    return {
      name: name!,
      type: 'string',
      required: true,
      description:
        name === 'kind'
          ? 'logo or banner.'
          : name === 'slug'
            ? 'The event slug.'
            : 'The ' + subject + ' ID.'
    };
  });
  return (
    <PageShell title={operation.title} description={operation.summary}>
      <SectionNav current='Reference' />
      <p className='text-muted-foreground text-sm'>
        <Link className='text-primary font-medium underline' href={referencePath}>
          API reference
        </Link>{' '}
        / {group.title} / {operation.title}
      </p>
      <section className={panelClass}>
        <div className='flex flex-wrap items-center gap-3'>
          <MethodBadge method={operation.method} />
          <code className='text-sm break-all'>
            {open ? operation.path : apiUrl('') + operation.path}
          </code>
        </div>
        {!open && (
          <dl className='grid gap-1 text-sm sm:grid-cols-[14rem_1fr] sm:gap-x-3'>
            <dt className='font-semibold'>Permission</dt>
            <dd>
              {group.resource ? (
                <code>
                  {group.resource}:{operation.access}
                </code>
              ) : (
                'None'
              )}
            </dd>
            <dt className='font-semibold'>Which keys</dt>
            <dd>{reachText[reachOf(operation)]}</dd>
          </dl>
        )}
        {operation.notes && (
          <ul className='text-muted-foreground list-disc pl-5 text-sm'>
            {operation.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </section>
      <Parameters title='Path parameters' params={pathParams} />
      <Parameters title='Query parameters' params={operation.query} />
      <Parameters
        title={operation.multipart ? 'Form fields (multipart/form-data)' : 'Body (JSON)'}
        params={operation.body}
      />
      <CodeBlock title='Example request' code={curlExample(operation, open)} />
      {typeof operation.response === 'string' ? (
        <section className={panelClass}>
          <h2 className='text-base font-semibold'>Response</h2>
          <p className='text-sm'>{operation.response}</p>
        </section>
      ) : (
        <CodeBlock
          title={'Response ' + (operation.status ?? 200)}
          code={JSON.stringify(operation.response, null, 2)}
        />
      )}
      {operation.errors && (
        <section className={panelClass}>
          <h2 className='text-base font-semibold'>Errors to handle</h2>
          <dl className='divide-y text-sm'>
            {operation.errors.map(([status, text]) => (
              <div key={status} className='flex gap-3 py-2'>
                <dt className='w-12 shrink-0 font-mono font-semibold'>{status}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <p className='text-muted-foreground text-sm'>
            The errors shared by every endpoint are in the{' '}
            <Link className='text-primary font-medium underline' href={referencePath}>
              guide
            </Link>
            .
          </p>
        </section>
      )}
    </PageShell>
  );
}
