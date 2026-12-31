'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';
import { apiRequest } from '@/lib/api-client';
import { workspaceHome } from '../model';

export type InviteMode =
  | 'open'
  | 'sign-in'
  | 'switch'
  | 'verify'
  | 'accept'
  | 'accepted'
  | 'expired'
  | 'revoked';

/** The modes whose button posts to the server. */
const actions: Partial<Record<InviteMode, { label: string; endpoint: string }>> = {
  accept: { label: 'Accept invitation', endpoint: '/workspace/accept-invitation' },
  verify: { label: 'Email verification link', endpoint: '/auth/send-verification-email' },
  switch: { label: 'Switch account', endpoint: '/auth/sign-out' }
};

export function InviteView({
  mode,
  email,
  organization
}: {
  mode: InviteMode;
  email?: string;
  organization?: string;
}) {
  const hydrated = useHydrated();
  const action = actions[mode];
  const opening = useRef(false);
  const [linkState, setLinkState] = useState<'opening' | 'ready' | 'failed'>('ready');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    async function openLink() {
      const token = window.location.hash.slice(1);
      if (!token || opening.current) return;
      opening.current = true;
      setLinkState('opening');
      window.history.replaceState(window.history.state, '', '/invite');
      setMessage('');
      try {
        const response = await apiRequest('/invitations/open', {
          method: 'POST',
          referrerPolicy: 'same-origin',
          body: JSON.stringify({ token })
        });
        if (!response.ok) {
          setMessage((await response.json()).error ?? 'Could not open this invitation.');
          setLinkState('failed');
          return;
        }
        if (!window.location.hash) window.location.replace('/invite');
      } catch {
        setMessage('Could not open this invitation. Reopen the link from your email to retry.');
        setLinkState('failed');
      } finally {
        opening.current = false;
        if (window.location.hash) void openLink();
      }
    }
    const onHashChange = () => void openLink();
    window.addEventListener('hashchange', onHashChange);
    onHashChange();
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  async function act() {
    if (!action || linkState !== 'ready' || opening.current || window.location.hash) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await apiRequest(action.endpoint, {
        method: 'POST',
        referrerPolicy: 'same-origin',
        body: JSON.stringify(mode === 'verify' ? { email, callbackURL: '/invite' } : {})
      });
      if (!response.ok) {
        if (response.status === 429) {
          setMessage('Too many attempts. Wait a moment and try again.');
          return;
        }
        if (mode !== 'accept') throw new Error();
        setMessage((await response.json()).error ?? 'Could not accept this invitation.');
      } else if (mode === 'verify') {
        setMessage('Check your inbox for the verification link.');
      } else {
        window.location.assign(mode === 'switch' ? '/sign-in?invite=1' : workspaceHome);
      }
    } catch {
      setMessage('Could not complete the request. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!hydrated || window.location.hash || linkState !== 'ready') {
    return (
      <p className='text-muted-foreground text-sm' role='status'>
        {linkState === 'failed' ? message : 'Opening invitation…'}
      </p>
    );
  }

  const description: Record<InviteMode, string> = {
    open: 'Open the link in your invitation email to join your team.',
    'sign-in': 'Sign in or create an account using ' + email + '.',
    switch: 'Sign in with ' + email + ' to accept this invitation.',
    verify: 'Verify ' + email + ' before joining your team.',
    accept: 'Accept this invitation to join ' + organization + '.',
    accepted: 'This invitation has already been accepted.',
    expired: 'This invitation has expired. Ask your team to send you a new one.',
    revoked: 'This invitation was revoked. Ask your team for a new one.'
  };
  return (
    <div className='space-y-4'>
      <p className='text-muted-foreground break-words text-sm'>{description[mode]}</p>
      {mode === 'sign-in' && (
        <div className='flex flex-wrap gap-2'>
          <Button render={<Link aria-label='Sign in' href='/sign-in?invite=1' />}>Sign in</Button>
          <Button variant='outline' render={<Link aria-label='Create account' href='/sign-up' />}>
            Create account
          </Button>
        </div>
      )}
      {action && (
        <Button onClick={act} disabled={busy}>
          {action.label}
        </Button>
      )}
      {mode === 'accepted' && (
        <Button render={<Link aria-label='Open dashboard' href={workspaceHome} />}>
          Open dashboard
        </Button>
      )}
      {message && (
        <p className='text-sm' role='status'>
          {message}
        </p>
      )}
    </div>
  );
}
