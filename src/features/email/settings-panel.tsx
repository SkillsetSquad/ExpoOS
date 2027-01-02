'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Field,
  FormMessage,
  FormSection,
  useWorkspaceAction
} from '@/features/workspace/components/forms';
import type { emailSettingsView } from './data';

type Settings = Awaited<ReturnType<typeof emailSettingsView>>;
type Pending = {
  operation: string;
  payload: object;
  title: string;
  description?: string;
  label: string;
  success: string;
};

const security = [
  { value: '587', label: 'STARTTLS (port 587)' },
  { value: '465', label: 'TLS (port 465)' }
];

export function EmailSettingsPanel({
  settings,
  ownerEmail
}: {
  settings: Settings;
  ownerEmail: string;
}) {
  const { busy, hydrated, message, submit } = useWorkspaceAction();
  const [pending, setPending] = useState<Pending | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [succeeded, setSucceeded] = useState(true);
  const disabled = busy || !hydrated;
  const { revision, configured, verificationRequired } = settings;

  function ask(action: Pending) {
    setCurrentPassword('');
    setPending(action);
  }

  async function act(operation: string, payload: object, success: string) {
    const saved = await submit(operation, { ...payload, revision }, success);
    setSucceeded(saved);
    return saved;
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    ask({
      operation: 'email-smtp',
      payload: values,
      title: 'Confirm SMTP settings',
      label: 'Verify and save',
      success: 'SMTP connection verified and settings saved.'
    });
  }

  function confirm(action: Pending) {
    const payload = { ...action.payload, currentPassword };
    setPending(null);
    setCurrentPassword('');
    void act(action.operation, payload, action.success);
  }

  function toggle() {
    ask({
      operation: 'email-verification',
      payload: { verificationRequired: !verificationRequired },
      title: verificationRequired ? 'Turn off email verification?' : 'Require email verification?',
      description: verificationRequired
        ? 'Invited users will still need a valid invitation for their email address.'
        : 'Unverified team members will be signed out. They can sign in again after verifying their address.',
      label: verificationRequired ? 'Turn off verification' : 'Require verification',
      success: verificationRequired
        ? 'Email verification turned off.'
        : 'Email verification required.'
    });
  }

  return (
    <div className='max-w-2xl space-y-4' id='email'>
      <FormSection title='Email'>
        <p className='text-muted-foreground text-sm'>
          {configured
            ? 'SMTP is configured for invitations, email verification, and password recovery.'
            : 'Set up SMTP to send invitations, verification emails, and password reset links.'}
        </p>
        <form method='post' onSubmit={save}>
          <fieldset key={revision} disabled={disabled} className='space-y-4'>
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field label='SMTP hostname'>
                <Input
                  name='hostname'
                  defaultValue={settings.hostname}
                  placeholder='smtp.example.com'
                  maxLength={253}
                  required
                />
              </Field>
              <Field label='Connection security'>
                <Select
                  name='port'
                  aria-label='Connection security'
                  defaultValue={settings.port}
                  options={security}
                />
              </Field>
              <Field label='SMTP username'>
                <Input
                  name='username'
                  defaultValue={settings.username}
                  maxLength={320}
                  autoComplete='off'
                  required
                />
              </Field>
              <Field label='SMTP password'>
                <Input
                  name='password'
                  type='password'
                  maxLength={2048}
                  autoComplete='new-password'
                  placeholder={configured ? 'Leave blank to keep saved password' : undefined}
                  required={!configured}
                />
              </Field>
              <Field label='Sender email address'>
                <Input
                  name='fromAddress'
                  type='email'
                  defaultValue={settings.fromAddress}
                  maxLength={254}
                  required
                />
              </Field>
              <Field label='Sender name (optional)'>
                <Input name='fromName' defaultValue={settings.fromName} maxLength={100} />
              </Field>
            </div>
            <Button type='submit'>Verify and save</Button>
          </fieldset>
        </form>
        {configured && (
          <div className='flex flex-wrap gap-2'>
            <Button
              type='button'
              variant='outline'
              disabled={disabled}
              onClick={() =>
                void act(
                  'email-test',
                  {},
                  'Accepted by SMTP server. Check your inbox at ' + ownerEmail + '.'
                )
              }
            >
              Send test email
            </Button>
            <Button
              type='button'
              variant='outline'
              disabled={disabled}
              onClick={() =>
                ask({
                  operation: 'email-disconnect',
                  payload: {},
                  title: 'Disconnect SMTP?',
                  description:
                    'Invitations, verification emails, and password reset emails will stop sending until SMTP is set up again.',
                  label: 'Disconnect SMTP',
                  success: 'SMTP disconnected.'
                })
              }
            >
              Disconnect SMTP
            </Button>
          </div>
        )}
        {configured && (
          <p className='text-muted-foreground text-sm'>
            Test emails go to {ownerEmail} using the saved settings.
          </p>
        )}
        <Link
          href='/admin/dashboard/organization/email-templates'
          className={buttonVariants({ variant: 'outline' })}
        >
          Email templates
        </Link>
      </FormSection>
      <FormSection title='Email verification'>
        <p className='text-muted-foreground text-sm'>
          {verificationRequired
            ? 'Invited users must verify their email address.'
            : 'Invited users can join without a separate email verification step.'}
        </p>
        <Button
          type='button'
          variant='outline'
          disabled={disabled || (!configured && !verificationRequired)}
          onClick={toggle}
        >
          {verificationRequired ? 'Turn off verification' : 'Require verification'}
        </Button>
        {!configured && !verificationRequired && (
          <p className='text-muted-foreground text-sm'>
            Set up SMTP before requiring verification.
          </p>
        )}
      </FormSection>
      {succeeded ? (
        <FormMessage>{message}</FormMessage>
      ) : (
        message && (
          <p role='alert' className='text-destructive text-sm'>
            {message}
          </p>
        )
      )}
      {pending && (
        <ConfirmDialog
          title={pending.title}
          description={pending.description}
          confirmLabel={pending.label}
          confirmDisabled={!currentPassword || disabled}
          onCancel={() => {
            setPending(null);
            setCurrentPassword('');
          }}
          onConfirm={() => confirm(pending)}
        >
          {() => (
            <Field label='Current ExpoOS password'>
              <Input
                type='password'
                autoComplete='current-password'
                maxLength={128}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || !currentPassword || disabled) return;
                  // The dialog hands focus back on closing, where this key must not act again.
                  event.preventDefault();
                  confirm(pending);
                }}
              />
            </Field>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
