'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { PageShell } from '@/components/layout/page-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/features/workspace/components/forms';
import { publicTickets, publicUnlock, type PublicTicket } from './api';
import { formatStamp, priceText } from './format';
import { ErrorText, StatusTag, message } from './ui-shared';

// Most visitors only look, so the sheet and its form checks load when someone registers.
const RegisterSheet = dynamic(() => import('./ui-register').then((m) => m.RegisterSheet));

function Detail({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <div>
      <h4 className='text-sm font-semibold'>{title}</h4>
      <p className='text-muted-foreground text-sm whitespace-pre-line break-words'>{text}</p>
    </div>
  );
}

function TicketCard({
  ticket,
  timezone,
  onRegister
}: {
  ticket: PublicTicket;
  timezone: string;
  onRegister: () => void;
}) {
  const valid =
    ticket.validFrom || ticket.validThrough
      ? [
          ticket.validFrom && `from ${formatStamp(ticket.validFrom, timezone)}`,
          ticket.validThrough && `through ${formatStamp(ticket.validThrough, timezone)}`
        ]
          .filter(Boolean)
          .join(' ')
      : '';
  return (
    <li className='bg-card space-y-3 rounded-xl border p-4 sm:p-5'>
      <div className='flex items-start justify-between gap-3'>
        <h3 className='flex min-w-0 items-center gap-2 text-base font-semibold break-words'>
          <span
            aria-hidden
            className='size-3 shrink-0 rounded-full border'
            style={{ backgroundColor: ticket.colour }}
          />
          {ticket.name}
        </h3>
        <span className='shrink-0 text-sm'>
          <StatusTag status={ticket.status} />
        </span>
      </div>
      <p className='text-lg font-bold tabular-nums'>{priceText(ticket)}</p>
      {ticket.taxMode !== 'NONE' && ticket.taxRate && (
        <p className='text-muted-foreground text-xs tabular-nums'>
          {ticket.taxLabel || 'Tax'} {ticket.taxRate}%
        </p>
      )}
      {ticket.description && (
        <p className='text-sm whitespace-pre-line break-words'>{ticket.description}</p>
      )}
      {ticket.status === 'SCHEDULED' && ticket.salesStart && (
        <p className='text-sm'>Sales start {formatStamp(ticket.salesStart, timezone)}</p>
      )}
      {valid && <p className='text-muted-foreground text-sm'>Valid {valid}</p>}
      <Detail title='Benefits' text={ticket.benefits} />
      <Detail title='Terms' text={ticket.terms} />
      <Detail title='Cancellation policy' text={ticket.cancellationPolicy} />
      {ticket.checkout && <Button onClick={onRegister}>Register</Button>}
    </li>
  );
}

export default function PublicCatalogue({
  slug,
  eventName,
  timezone,
  items
}: {
  slug: string;
  eventName: string;
  timezone: string;
  items: PublicTicket[];
}) {
  const [unlocked, setUnlocked] = useState<PublicTicket[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retryToken, setRetryToken] = useState('');
  const requestVersion = useRef(0);
  const [listed, setListed] = useState(items);
  const [registering, setRegistering] = useState<PublicTicket | null>(null);
  /** What unlocked each private ticket, which registering for it needs again. */
  const [tokens, setTokens] = useState<Record<string, string>>({});

  async function refresh() {
    try {
      setListed((await publicTickets(slug)).items);
    } catch {
      // The next refresh tries again, and registering checks availability anyway.
    }
  }

  // Availability changes as other people register.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 15_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  async function unlock(body: { token: string } | { code: string }) {
    const version = ++requestVersion.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await publicUnlock(slug, body);
      if (version !== requestVersion.current) return false;
      setUnlocked((current) => {
        const incoming = new Map(result.items.map((t) => [t.id, t]));
        return [...current.filter((t) => !incoming.has(t.id)), ...result.items];
      });
      const value = 'token' in body ? body.token : body.code;
      setTokens((current) => ({
        ...current,
        ...Object.fromEntries(result.items.map((t) => [t.id, value]))
      }));
      if ('token' in body) setRetryToken((current) => (current === body.token ? '' : current));
      setNotice(
        result.items.length
          ? `${result.items.length} ticket${result.items.length === 1 ? '' : 's'} unlocked.`
          : 'No tickets matched.'
      );
      return true;
    } catch (err) {
      if (version === requestVersion.current) setError(message(err, 'Could not unlock tickets.'));
      return false;
    } finally {
      if (version === requestVersion.current) setBusy(false);
    }
  }

  useEffect(() => {
    function processFragment() {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
      if (!token) return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      setRetryToken(token);
      void unlock({ token });
    }
    processFragment();
    window.addEventListener('hashchange', processFragment);
    return () => window.removeEventListener('hashchange', processFragment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !code.trim()) return;
    void unlock({ code: code.trim() }).then((ok) => ok && setCode(''));
  }

  const all = useMemo(() => {
    const fresh = new Map(unlocked.map((t) => [t.id, t]));
    return [
      ...listed.map((t) => fresh.get(t.id) ?? t),
      ...unlocked.filter((t) => !listed.some((item) => item.id === t.id))
    ];
  }, [listed, unlocked]);

  const groups = useMemo(() => {
    const map = new Map<string, PublicTicket[]>();
    for (const ticket of all) {
      const key = ticket.category ?? '';
      map.set(key, [...(map.get(key) ?? []), ticket]);
    }
    return [...map.entries()];
  }, [all]);

  return (
    <PageShell title={`${eventName} — Tickets`} description={`Times use ${timezone}.`}>
      {all.length === 0 && (
        <p className='text-muted-foreground rounded-xl border border-dashed py-8 text-center text-sm'>
          No tickets are listed right now. If you have an invite link or access code, use it below.
        </p>
      )}
      {groups.map(([category, tickets]) => (
        <section key={category} className='space-y-3'>
          {category && <h2 className='text-base font-semibold'>{category}</h2>}
          <ul className='grid gap-3 md:grid-cols-2'>
            {tickets.map((ticket) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                timezone={timezone}
                onRegister={() => setRegistering(ticket)}
              />
            ))}
          </ul>
        </section>
      ))}
      <form onSubmit={submit} className='bg-card max-w-md space-y-3 rounded-xl border p-4 sm:p-5'>
        <h2 className='text-base font-semibold'>Have an access code?</h2>
        <Field label='Access code'>
          <Input
            value={code}
            autoComplete='off'
            autoCapitalize='off'
            spellCheck={false}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Button type='submit' disabled={busy || !code.trim()}>
          {busy ? 'Checking…' : 'Unlock tickets'}
        </Button>
        {notice && (
          <p role='status' className='text-muted-foreground text-sm'>
            {notice}
          </p>
        )}
        <ErrorText>{error}</ErrorText>
        {retryToken && error && (
          <Button
            type='button'
            variant='outline'
            disabled={busy}
            onClick={() => void unlock({ token: retryToken })}
          >
            Retry invite link
          </Button>
        )}
      </form>
      {registering && (
        <RegisterSheet
          slug={slug}
          ticket={registering}
          token={tokens[registering.id]}
          onClose={() => {
            setRegistering(null);
            void refresh();
          }}
        />
      )}
    </PageShell>
  );
}
