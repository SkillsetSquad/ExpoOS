'use client';

import { useState } from 'react';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { permissionLabels, type EventPermission, type Grant, type WorkspaceRole } from '../model';
import { Field } from './forms';

export type EventOption = { id: string; name: string };

const permissions = Object.entries(permissionLabels) as [EventPermission, string][];

/** Reads the role and event grants that AccessFields puts into a form. */
export function readAccess(data: FormData) {
  return {
    role: data.get('role') ?? 'STAFF',
    grants: data.getAll('grant').map((value) => {
      const [eventId, permission] = String(value).split(':');
      return { eventId, permission };
    })
  };
}

export function describeGrants(grants: Grant[], events: EventOption[]) {
  return grants
    .map((grant) => {
      const event = events.find((item) => item.id === grant.eventId);
      return (event?.name ?? 'Event') + ' · ' + permissionLabels[grant.permission];
    })
    .join(', ');
}

export function AccessFields({
  events,
  mayGrantAdmin,
  current
}: {
  events: EventOption[];
  mayGrantAdmin: boolean;
  current?: { role: WorkspaceRole; grants: Grant[] };
}) {
  const [role, setRole] = useState(current?.role ?? 'STAFF');
  return (
    <div className='space-y-3'>
      {mayGrantAdmin && (
        <Field label='Role'>
          <NativeSelect
            name='role'
            className='w-full'
            value={role}
            onChange={(e) => setRole(e.target.value as WorkspaceRole)}
          >
            <NativeSelectOption value='STAFF'>Staff</NativeSelectOption>
            <NativeSelectOption value='ADMIN'>Admin</NativeSelectOption>
          </NativeSelect>
        </Field>
      )}
      {role === 'STAFF' && (
        <fieldset className='space-y-2'>
          <legend className='text-sm font-medium'>Event access</legend>
          {!events.length && (
            <p className='text-muted-foreground text-sm'>Create an event to assign staff to it.</p>
          )}
          {events.map((event) => (
            <div
              key={event.id}
              className='flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm'
            >
              <span className='break-words'>{event.name}</span>
              <div className='flex flex-wrap gap-3'>
                {permissions.map(([permission, label]) => (
                  <label key={permission} className='flex items-center gap-1.5'>
                    <input
                      type='checkbox'
                      name='grant'
                      value={event.id + ':' + permission}
                      defaultChecked={current?.grants.some(
                        (grant) => grant.eventId === event.id && grant.permission === permission
                      )}
                      aria-label={label + ' for ' + event.name}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
      )}
    </div>
  );
}
