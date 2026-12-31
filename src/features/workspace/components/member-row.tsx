'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { canManageRole, roleNames, type Grant, type WorkspaceRole } from '../model';
import { AccessFields, describeGrants, readAccess, type EventOption } from './access-fields';
import { FormMessage, useWorkspaceAction } from './forms';

export type Member = {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  revision: number;
  grants: Grant[];
};

export function MemberRow({
  member,
  events,
  viewer
}: {
  member: Member;
  events: EventOption[];
  viewer: WorkspaceRole;
}) {
  const { busy, hydrated, message, submit } = useWorkspaceAction();
  // The edit form is built on first open, so a long team list stays light.
  const [opened, setOpened] = useState(false);
  const [removing, setRemoving] = useState(false);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const access = readAccess(new FormData(e.currentTarget));
    void submit(
      'edit-member',
      { id: member.id, revision: member.revision, ...access },
      'Team access saved.'
    );
  }
  return (
    <li className='space-y-3 py-4'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div className='min-w-0'>
          <p className='font-medium break-words'>{member.name}</p>
          <p className='text-muted-foreground text-sm break-all'>{member.email}</p>
        </div>
        <span className='text-sm font-medium'>{roleNames[member.role]}</span>
      </div>
      {member.role === 'STAFF' && (
        <p className='text-muted-foreground text-sm'>
          {describeGrants(member.grants, events) || 'Awaiting event assignment'}
        </p>
      )}
      {canManageRole(viewer, member.role) && (
        <details
          // Covers a list opened before the page became interactive.
          ref={(node) => {
            if (node?.open) setOpened(true);
          }}
          onToggle={() => setOpened(true)}
          className='space-y-3'
        >
          <summary className='text-primary w-fit cursor-pointer text-sm font-medium'>
            Manage access
          </summary>
          {opened && (
            <form method='post' onSubmit={save}>
              <fieldset disabled={busy || !hydrated} className='space-y-3'>
                <AccessFields
                  key={member.revision}
                  current={member}
                  events={events}
                  mayGrantAdmin={canManageRole(viewer, 'ADMIN')}
                />
                <div className='flex flex-wrap gap-2'>
                  <Button type='submit' variant='outline'>
                    Save access
                  </Button>
                  {!removing && (
                    <Button type='button' variant='ghost' onClick={() => setRemoving(true)}>
                      Remove member
                    </Button>
                  )}
                  {removing && (
                    <>
                      <Button
                        type='button'
                        variant='destructive'
                        onClick={() =>
                          void submit(
                            'remove-member',
                            { id: member.id, revision: member.revision },
                            'Member removed.'
                          )
                        }
                      >
                        Confirm removal
                      </Button>
                      <Button type='button' variant='ghost' onClick={() => setRemoving(false)}>
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </fieldset>
            </form>
          )}
        </details>
      )}
      <FormMessage>{message}</FormMessage>
    </li>
  );
}
