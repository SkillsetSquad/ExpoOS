import { roleLabels } from '@/features/companies/components/types';
import { panelClass } from '@/features/workspace/components/form-styles';
import { formatDate as formatCalDate } from '@/lib/calendar';
import type { CompanyProfile } from './types';

export function OverviewTab({ profile }: { profile: CompanyProfile }) {
  return (
    <div className='grid gap-5 lg:grid-cols-2'>
      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Billing details</h2>
        {!(
          profile.billingName ||
          profile.billingTaxId ||
          profile.billingEmail ||
          profile.billingAddress ||
          profile.billingCity ||
          profile.billingPostalCode ||
          profile.billingCountry
        ) ? (
          <p className='text-muted-foreground text-sm'>No billing details yet.</p>
        ) : (
          <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm'>
            {profile.billingName && (
              <>
                <dt className='text-muted-foreground'>Name</dt>
                <dd>{profile.billingName}</dd>
              </>
            )}
            {profile.billingTaxId && (
              <>
                <dt className='text-muted-foreground'>Tax ID</dt>
                <dd className='font-mono'>{profile.billingTaxId}</dd>
              </>
            )}
            {profile.billingEmail && (
              <>
                <dt className='text-muted-foreground'>Email</dt>
                <dd>{profile.billingEmail}</dd>
              </>
            )}
            {profile.billingAddress && (
              <>
                <dt className='text-muted-foreground'>Address</dt>
                <dd className='whitespace-pre-wrap'>{profile.billingAddress}</dd>
              </>
            )}
            {profile.billingCity && (
              <>
                <dt className='text-muted-foreground'>City</dt>
                <dd>{profile.billingCity}</dd>
              </>
            )}
            {profile.billingPostalCode && (
              <>
                <dt className='text-muted-foreground'>Pin / Postal</dt>
                <dd className='font-mono'>{profile.billingPostalCode}</dd>
              </>
            )}
            {profile.billingCountry && (
              <>
                <dt className='text-muted-foreground'>Country</dt>
                <dd>{profile.billingCountry}</dd>
              </>
            )}
          </dl>
        )}
      </section>

      <section className={panelClass}>
        <h2 className='text-base font-semibold'>Event participation</h2>
        {profile.events.length === 0 ? (
          <p className='text-muted-foreground text-sm'>Not linked to any events yet.</p>
        ) : (
          <ul className='divide-y -mx-1'>
            {profile.events.map((link) => (
              <li
                key={link.event.id}
                className='flex items-center justify-between gap-3 px-1 py-2.5'
              >
                <div className='min-w-0'>
                  <p className='font-medium text-sm truncate'>{link.event.name}</p>
                  <p className='text-muted-foreground text-xs'>
                    {link.event.city && <span>{link.event.city} · </span>}
                    {displayEventDate(link.event.startDate)}
                    {' · '}
                    <span className='font-medium'>{roleLabels[link.role]}</span>
                  </p>
                </div>
                <div className='text-xs text-right text-muted-foreground shrink-0'>
                  {link.contacts.length} contact{link.contacts.length !== 1 ? 's' : ''}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Displays a YYYY-MM-DD event date using the shared calendar helper. */
function displayEventDate(iso: string | null) {
  if (!iso) return 'TBD';
  try {
    return formatCalDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}
