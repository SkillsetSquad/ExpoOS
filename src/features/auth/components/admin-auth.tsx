import { Suspense, type ReactNode } from 'react';
import { Icons } from '@/components/icons';
import { LoginForm } from './login-form';
export function AdminAuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className='bg-muted/40 flex min-h-svh items-center justify-center px-5 py-12'>
      <section
        aria-labelledby='admin-auth-title'
        className='bg-card w-full max-w-md space-y-6 rounded-2xl border p-7 shadow-sm'
      >
        <div className='flex items-center gap-2 text-lg font-semibold'>
          <span className='bg-primary text-primary-foreground rounded-lg p-2'>
            <Icons.sparkles className='size-5' />
          </span>
          ExpoOS
        </div>
        <h1 id='admin-auth-title' className='text-2xl font-semibold tracking-tight'>
          {title}
        </h1>
        {children}
      </section>
    </main>
  );
}
export function AdminSignIn() {
  return (
    <AdminAuthShell title='Sign in'>
      <Suspense>
        <LoginForm />
      </Suspense>
    </AdminAuthShell>
  );
}
export function AdminSignUp() {
  return (
    <AdminAuthShell title='Create your account'>
      <Suspense>
        <LoginForm signup />
      </Suspense>
    </AdminAuthShell>
  );
}
