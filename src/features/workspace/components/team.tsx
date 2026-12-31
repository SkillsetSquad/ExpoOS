import { canManageRole, type WorkspaceRole } from '../model';
import type { EventOption } from './access-fields';
import { panelClass } from './form-styles';
import { InvitationRow, type Invitation } from './invitation-row';
import { InviteForm } from './invite-form';
import { MemberRow, type Member } from './member-row';

/** A server component. Only the form and each row hydrate. */
export function Team({
  events,
  members,
  invitations,
  olderHidden,
  viewer
}: {
  events: EventOption[];
  members: Member[];
  invitations: Invitation[];
  olderHidden: boolean;
  viewer: WorkspaceRole;
}) {
  return (
    <div className='grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'>
      <InviteForm events={events} mayGrantAdmin={canManageRole(viewer, 'ADMIN')} />
      <div className='grid gap-5'>
        <section className={panelClass}>
          <h2 className='text-base font-semibold'>Team members</h2>
          <ul className='divide-y'>
            {members.map((member) => (
              <MemberRow key={member.id} member={member} events={events} viewer={viewer} />
            ))}
          </ul>
        </section>
        <section className={panelClass}>
          <h2 className='text-base font-semibold'>Invitations</h2>
          {invitations.length ? (
            <ul className='divide-y'>
              {invitations.map((invitation) => (
                <InvitationRow
                  key={invitation.id}
                  invitation={invitation}
                  events={events}
                  viewer={viewer}
                />
              ))}
            </ul>
          ) : (
            <p className='text-muted-foreground text-sm'>No invitations yet.</p>
          )}
          {olderHidden && (
            <p className='text-muted-foreground text-sm'>
              Older accepted and revoked invitations are listed in Activity.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
