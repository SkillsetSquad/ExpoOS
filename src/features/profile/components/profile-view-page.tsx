'use client';
import { authenticatorKey } from '../utils/form-schema';
import { useState } from 'react';
import { useAccount } from '@/components/layout/providers';
import { PageHeader } from '@/components/layout/page-header';
import { useAppForm } from '@/lib/form';
import { apiClient } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { useRouter } from 'next/navigation';

export default function ProfileViewPage({
  email,
  emailVerified,
  twoFactorEnabled,
  showEmailVerification
}: {
  email: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  showEmailVerification: boolean;
}) {
  const profile = useAccount();
  const router = useRouter();
  const hydrated = useHydrated();
  const [setup, setSetup] = useState<{ key: string; codes: string[] }>();
  const [message, setMessage] = useState('');
  const form = useAppForm({
    defaultValues: { password: '', code: '' },
    onSubmit: async ({ value }) => {
      try {
        const action = setup ? 'verify-totp' : twoFactorEnabled ? 'disable' : 'enable';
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
          router.refresh();
          setMessage(
            twoFactorEnabled
              ? 'Two-factor authentication disabled.'
              : 'Two-factor authentication enabled.'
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
      {showEmailVerification && !emailVerified && (
        <section className='space-y-3 rounded-xl border p-5'>
          <h2 className='font-bold'>Password recovery</h2>
          <p className='text-muted-foreground text-sm'>
            Confirm your email to recover your account if you forget your password. This is
            optional.
          </p>
          <Button
            variant='outline'
            disabled={!hydrated}
            onClick={async () => {
              try {
                await apiClient('/auth/send-verification-email', {
                  method: 'POST',
                  body: JSON.stringify({
                    email,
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
        method='post'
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
          <form.SubmitButton disabled={!hydrated}>
            {setup
              ? 'Confirm code'
              : twoFactorEnabled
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
