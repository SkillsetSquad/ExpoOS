'use client';
import { authenticatorKey } from '../utils/form-schema';
import { useState } from 'react';
import { useAccount } from '@/components/layout/providers';
import { PageHeader } from '@/components/layout/page-header';
import { useAppForm } from '@/lib/form';
import { apiClient } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';

export default function ProfileViewPage() {
  const profile = useAccount();
  const { data, refetch } = useQuery({
    queryKey: ['my-account'],
    queryFn: () =>
      apiClient<{ user: { twoFactorEnabled: boolean; emailVerified: boolean; email: string } }>(
        '/auth/get-session'
      )
  });
  const [setup, setSetup] = useState<{ key: string; codes: string[] }>();
  const [message, setMessage] = useState('');
  const enabled = data?.user.twoFactorEnabled;
  const form = useAppForm({
    defaultValues: { password: '', code: '' },
    onSubmit: async ({ value }) => {
      try {
        const action = setup ? 'verify-totp' : enabled ? 'disable' : 'enable';
        const result = await apiClient<{ totpURI: string; backupCodes: string[] }>(
          '/auth/two-factor/' + action,
          {
            method: 'POST',
            body: JSON.stringify(setup ? { code: value.code } : { password: value.password })
          }
        );
        form.reset();
        if (action === 'enable') {
          setSetup({ key: authenticatorKey(result.totpURI), codes: result.backupCodes });
          setMessage('');
        } else {
          setSetup(undefined);
          await refetch();
          setMessage(
            enabled ? 'Two-factor authentication disabled.' : 'Two-factor authentication enabled.'
          );
        }
      } catch {
        setMessage('Check your password or authenticator code and try again.');
      }
    }
  });
  return (
    <main className='max-w-2xl space-y-4 p-4 md:p-6'>
      <PageHeader
        title='Your account'
        description={
          <>
            {profile?.user.fullName} · {profile?.user.username}
          </>
        }
      />
      {message && (
        <p
          role='status'
          className='bg-secondary text-secondary-foreground rounded-lg px-3 py-2 text-sm'
        >
          {message}
        </p>
      )}
      {data && !data.user.emailVerified && (
        <section className='space-y-3 rounded-xl border p-5'>
          <h2 className='font-bold'>Password recovery</h2>
          <p className='text-muted-foreground text-sm'>
            Confirm your email to recover your account if you forget your password. This is
            optional.
          </p>
          <Button
            variant='outline'
            onClick={async () => {
              try {
                await apiClient('/auth/send-verification-email', {
                  method: 'POST',
                  body: JSON.stringify({
                    email: data.user.email,
                    callbackURL: '/admin/dashboard/account'
                  })
                });
                setMessage('Check your inbox for a confirmation link.');
              } catch {
                setMessage('Could not send a confirmation link. Please try again.');
              }
            }}
          >
            Confirm email
          </Button>
        </section>
      )}
      <form
        className='space-y-4 rounded-xl border p-5'
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <h2 className='font-bold'>Two-factor authentication</h2>
        {setup ? (
          <>
            <p>Enter this setup key in your authenticator app.</p>
            <code className='break-all'>{setup.key}</code>
            <p>Save your one-time recovery codes privately before continuing.</p>
            <pre className='text-sm'>{setup.codes.join('\n')}</pre>
            <form.AppField name='code'>
              {(f) => <f.TextField label='Authenticator code' required />}
            </form.AppField>
          </>
        ) : (
          <form.AppField name='password'>
            {(f) => (
              <f.TextField
                label='Current password'
                type='password'
                autoComplete='current-password'
                required
              />
            )}
          </form.AppField>
        )}
        <form.AppForm>
          <form.SubmitButton disabled={!data}>
            {setup
              ? 'Confirm code'
              : enabled
                ? 'Disable two-factor authentication'
                : 'Set up authenticator'}
          </form.SubmitButton>
        </form.AppForm>
      </form>
      <section className='space-y-3 rounded-xl border p-5'>
        <h2 className='font-bold'>Other devices</h2>
        <p className='text-muted-foreground text-sm'>
          End every session except the one on this device.
        </p>
        <Button
          variant='outline'
          onClick={async () => {
            try {
              await apiClient('/auth/revoke-other-sessions', { method: 'POST', body: '{}' });
              setMessage('Signed out on other devices.');
            } catch {
              setMessage('Unable to sign out other devices.');
            }
          }}
        >
          Sign out other devices
        </Button>
      </section>
    </main>
  );
}
