import { Suspense } from 'react';
import { AdminAuthShell } from './auth-shell';
import { LoginForm } from './login-form';

export function AdminSignIn() {
  return (
    <AdminAuthShell title='Sign in'>
      <Suspense>
        <LoginForm />
      </Suspense>
    </AdminAuthShell>
  );
}
export function AdminSignUp({ invitedEmail }: { invitedEmail: string }) {
  return (
    <AdminAuthShell title='Create your account'>
      <Suspense>
        <LoginForm invitedEmail={invitedEmail} />
      </Suspense>
    </AdminAuthShell>
  );
}
