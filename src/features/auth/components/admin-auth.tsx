import { Suspense, type ReactNode } from 'react';
import { BrandMark } from '@/components/brand-mark';
import { LoginForm } from './login-form';

export function AdminAuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className='bg-background grid min-h-svh grid-rows-[auto_1fr] lg:grid-cols-2 lg:grid-rows-1'>
      {/* The back of the truck: a banner on phones, half the screen on desktop. */}
      <div className='bg-deep text-cream flex flex-col lg:p-8'>
        <div aria-hidden className='painted-stripe h-4 lg:hidden' />
        <div className='lg:border-yellow lg:bg-pink flex flex-col lg:flex-1 lg:overflow-hidden lg:rounded-2xl lg:border-8'>
          <div aria-hidden className='painted-stripe hidden h-5 lg:block' />
          <div className='flex items-center gap-3 px-5 py-4 lg:flex-1 lg:flex-col lg:justify-center lg:gap-6 lg:p-10 lg:text-center'>
            <BrandMark className='lg:hidden' />
            <p className='font-display lg:text-yellow text-2xl leading-tight lg:text-7xl'>ExpoOS</p>
            <p className='hidden max-w-[22ch] text-xl font-semibold text-balance text-white lg:block'>
              The open-source operating system for events.
            </p>
          </div>
          <div aria-hidden className='road-line hidden h-6 lg:block' />
        </div>
      </div>
      <div className='flex items-start justify-center px-5 py-10 lg:items-center'>
        <section aria-labelledby='admin-auth-title' className='w-full max-w-sm space-y-6'>
          <h1 id='admin-auth-title' className='font-display text-3xl'>
            {title}
          </h1>
          {children}
        </section>
      </div>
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
