import Link from 'next/link';
import { PageShell } from '@/components/layout/page-shell';
import { CodeBlock } from '@/features/api/components/code-block';
import { MethodBadge } from '@/features/api/components/method-badge';
import { apiPath, referencePath, SectionNav } from '@/features/api/components/section-nav';
import { apiUrl } from '@/features/api/define';
import { documentedGroups } from '@/features/api/registry';
import { requestsPerMinute } from '@/features/api/scopes';
import { requireWorkspaceManager } from '@/features/workspace/access';
import { panelClass } from '@/features/workspace/components/form-styles';

export const metadata = { title: 'API reference' };

const errors = [
  ['400', 'A field is missing, unknown or invalid. The message says which.'],
  ['401', 'No key, a wrong key or a revoked one.'],
  ['403', 'The key lacks the permission, or needs to reach all events.'],
  ['404', 'No such record, or an event the key cannot reach.'],
  ['409', 'Stale revision, duplicate, or the record is locked. Read it again.'],
  ['413 / 415', 'Body too large, or the wrong Content-Type.'],
  ['429', 'Rate limit. Wait for the number of seconds in Retry-After.'],
  ['500', 'Something failed on the server.']
];

const rules = [
  ['Server to server', 'Keep keys on your server. Browsers on other sites are not allowed in.'],
  [
    'JSON',
    'Send Content-Type: application/json. Uploads use multipart/form-data. Unknown fields are rejected, so typos never pass silently.'
  ],
  ['Values', 'Dates are YYYY-MM-DD, times ISO 8601 in UTC, and money is a decimal string.'],
  [
    'Changing records',
    'Send the revision you last read. If someone changed the record since, you get 409 instead of overwriting their work.'
  ],
  [
    'Safe retries',
    'Where a requestId is asked for, generate one per action and reuse it when retrying. Nothing is recorded twice.'
  ],
  [
    'Pages',
    'When a response has nextCursor, pass it as after. Attendees and registrations use page.'
  ],
  ['Rate limit', requestsPerMinute + ' requests a minute for each key. See X-RateLimit-Remaining.'],
  [
    'Keys',
    'A key acts like an admin within its permissions and events. It is revoked if the admin who made it loses that role.'
  ]
];

export default async function ReferencePage() {
  await requireWorkspaceManager();
  return (
    <PageShell title='API reference' description={'Base URL: ' + apiUrl('')}>
      <SectionNav current='Reference' />
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Start here</h2>
        <p className='text-sm'>
          Create a key under{' '}
          <Link className='text-primary font-medium underline' href={apiPath}>
            Keys
          </Link>
          , then send it as a bearer token. <code>GET /me</code> tells you what a key can do.
        </p>
      </section>
      <CodeBlock
        title='Your first request'
        code={'curl "' + apiUrl('/me') + '" \\\n  -H "Authorization: Bearer $EXPOOS_API_KEY"'}
      />
      <CodeBlock
        title='From JavaScript on your server'
        code={`const response = await fetch('${apiUrl('/events')}', {
  headers: { Authorization: 'Bearer ' + process.env.EXPOOS_API_KEY }
});
const data = await response.json();
if (!response.ok) throw new Error(data.error);`}
      />
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>How it works</h2>
        <dl className='space-y-3 text-sm'>
          {rules.map(([term, text]) => (
            <div key={term}>
              <dt className='font-semibold'>{term}</dt>
              <dd className='text-muted-foreground'>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Errors</h2>
        <p className='text-muted-foreground text-sm'>
          Every error is JSON like <code>{'{ "error": "Missing required field: name." }'}</code>
        </p>
        <dl className='divide-y text-sm'>
          {errors.map(([status, text]) => (
            <div key={status} className='flex gap-3 py-2'>
              <dt className='w-20 shrink-0 font-mono font-semibold'>{status}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Every endpoint</h2>
        <p className='text-sm'>
          <a className='text-primary font-medium underline' href={apiUrl('/openapi.json')}>
            Download openapi.json
          </a>{' '}
          to import them into Postman or generate a client.
        </p>
        {documentedGroups.map((group) => (
          <div key={group.id} className='space-y-1'>
            <h3 className='text-sm font-semibold'>{group.title}</h3>
            <p className='text-muted-foreground text-sm'>{group.description}</p>
            <ul className='divide-y'>
              {group.operations.map((operation) => (
                <li key={operation.id}>
                  <Link
                    href={referencePath + '/' + group.id + '/' + operation.id}
                    className='hover:bg-muted flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm pointer-coarse:min-h-11'
                  >
                    <MethodBadge method={operation.method} />
                    <span className='font-medium'>{operation.title}</span>
                    <code className='text-muted-foreground text-xs break-all'>
                      {operation.path}
                    </code>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Not available by API</h2>
        <p className='text-muted-foreground text-sm'>
          Sign-in, passwords, two-factor authentication, sessions, first-owner setup, accepting an
          invitation, managing owners and admins, and creating API keys stay in the dashboard.
        </p>
      </section>
    </PageShell>
  );
}
