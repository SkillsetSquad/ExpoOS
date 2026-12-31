'use client';
import { useState } from 'react';
import { syncSubmittedFields } from '../submitted-fields';
import { useSearchParams } from 'next/navigation';
import { useAppForm } from '@/lib/form';
import { apiRequest } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { workspaceHome } from '@/features/workspace/model';

export function LoginForm({ invitedEmail }: { invitedEmail?: string }) {
  const signup = Boolean(invitedEmail);
  // A controlled input can lose pre-hydration edits when a sibling changes.
  const ready = useHydrated();
  const params = useSearchParams();
  const returningToInvite = signup || params.get('invite') === '1';
  const signIn = returningToInvite ? '/sign-in?invite=1' : '/sign-in';
  const reset = params.get('reset');
  const [mode, setMode] = useState(reset ? 'reset' : signup ? 'signup' : 'signin');
  const [message, setMessage] = useState(
    !reset && params.get('passwordUpdated') === '1'
      ? 'Password updated. Sign in with your new password.'
      : ''
  );
  const second = mode === 'totp' || mode === 'backup';
  const form = useAppForm({
    defaultValues: { name: '', email: invitedEmail ?? '', password: '', code: '' },
    onSubmit: async ({ value }) => {
      setMessage('');
      const { name, email, password, code } = value;
      const credentials = { email: invitedEmail ?? email.trim(), password };
      const [path, body] =
        mode === 'forgot'
          ? ['/auth/request-password-reset', { email }]
          : mode === 'reset'
            ? ['/auth/reset-password', { newPassword: password, token: reset }]
            : second
              ? [
                  '/auth/two-factor/verify-' + (mode === 'backup' ? 'backup-code' : 'totp'),
                  { code }
                ]
              : signup
                ? [
                    '/auth/sign-up/email',
                    {
                      ...credentials,
                      name: name.trim(),
                      callbackURL: signIn
                    }
                  ]
                : ['/auth/sign-in/email', { ...credentials, callbackURL: signIn }];
      try {
        const response = await apiRequest(String(path), {
          method: 'POST',
          // Send the same-origin POST origin without disclosing reset URLs.
          referrer: '',
          referrerPolicy: 'same-origin',
          body: JSON.stringify(body)
        });
        const data = await response.json();
        if (!response.ok) {
          setMessage(
            response.status === 429
              ? 'Too many attempts. Please wait and try again.'
              : data.code === 'EMAIL_NOT_VERIFIED'
                ? 'Check your inbox to confirm your email.'
                : second
                  ? 'Check your code and try again.'
                  : mode === 'signup'
                    ? 'Unable to create this account. Check your details or sign in.'
                    : 'Unable to continue. Check your details and try again.'
          );
          return;
        }
        if (mode === 'forgot') {
          setMessage('If your account is eligible, check your email for a reset link.');
          return;
        }
        if (mode === 'reset') {
          window.location.replace(signIn + (returningToInvite ? '&' : '?') + 'passwordUpdated=1');
          return;
        }
        if (data.twoFactorRedirect) {
          setMode('totp');
          form.setFieldValue('password', '');
          return;
        }
        if (signup && !data.token) {
          setMessage('Check your inbox to confirm your email before signing in.');
          return;
        }
        window.location.assign(returningToInvite ? '/invite' : workspaceHome);
      } catch {
        setMessage('Connection failed. Please try again.');
      }
    }
  });
  return (
    <form
      method='post'
      aria-busy={!ready}
      onSubmit={(event) => {
        event.preventDefault();
        syncSubmittedFields(new FormData(event.currentTarget), (key, value) => {
          if (form.getFieldValue(key) !== value) form.setFieldValue(key, value);
        });
        void form.handleSubmit();
      }}
    >
      <fieldset disabled={!ready} className='min-w-0 space-y-5'>
        {mode === 'signup' && (
          <form.AppField name='name'>
            {(f) => <f.TextField label='Name' required autoComplete='name' maxLength={100} />}
          </form.AppField>
        )}
        {!second && !reset && (
          <form.AppField name='email'>
            {(f) => (
              <f.TextField
                label='Email'
                type='email'
                required
                autoComplete='email'
                readOnly={signup}
              />
            )}
          </form.AppField>
        )}
        {!second && mode !== 'forgot' && (
          <form.AppField name='password'>
            {(f) => (
              <f.TextField
                label={reset ? 'New password' : 'Password'}
                type='password'
                required
                minLength={signup || reset ? 12 : 1}
                description={signup || reset ? 'Use at least 12 characters.' : undefined}
                autoComplete={signup || reset ? 'new-password' : 'current-password'}
              />
            )}
          </form.AppField>
        )}
        {second && (
          <form.AppField name='code'>
            {(f) => (
              <f.TextField
                label={mode === 'totp' ? 'Authenticator code' : 'Recovery code'}
                required
                autoComplete='one-time-code'
              />
            )}
          </form.AppField>
        )}
        {message && (
          <p role='status' className='text-sm'>
            {message}
          </p>
        )}
        <form.AppForm>
          <form.SubmitButton className='w-full'>
            {second
              ? 'Verify'
              : mode === 'forgot'
                ? 'Email reset link'
                : reset
                  ? 'Set password'
                  : signup
                    ? 'Create account'
                    : 'Sign in'}
          </form.SubmitButton>
        </form.AppForm>
        <div className='flex flex-wrap items-center justify-between gap-3 text-sm'>
          {second ? (
            <Button
              type='button'
              variant='link'
              onClick={() => setMode(mode === 'totp' ? 'backup' : 'totp')}
            >
              {mode === 'totp' ? 'Use recovery code' : 'Use authenticator'}
            </Button>
          ) : (
            <>
              {(signup || reset || mode === 'forgot') && (
                <a className='text-primary underline-offset-4 hover:underline' href={signIn}>
                  Back to sign in
                </a>
              )}
              {mode === 'signin' && (
                <Button
                  type='button'
                  variant='link'
                  onClick={() => {
                    setMessage('');
                    setMode('forgot');
                  }}
                >
                  Forgot password?
                </Button>
              )}
            </>
          )}
        </div>
      </fieldset>
    </form>
  );
}
