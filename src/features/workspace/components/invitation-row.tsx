'use client';

import { Button } from '@/components/ui/button';
import {
  canManageRole,
  roleNames,
  type DeliveryState,
  type Grant,
  type InvitationStatus,
  type WorkspaceRole
} from '../model';
import { describeGrants, type EventOption } from './access-fields';
import { FormMessage, useWorkspaceAction } from './forms';

export type Invitation = {
  id: string;
  email: string;
  role: WorkspaceRole;
  status: InvitationStatus;
  delivery: DeliveryState;
  expires: string;
  grants: Grant[];
};

const statusNames: Record<InvitationStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  expired: 'Expired',
  revoked: 'Revoked'
};
const deliveryNames: Record<DeliveryState, string> = {
  sent: 'Accepted by mail service',
  sending: 'Sending',
  unconfirmed: 'Delivery unconfirmed',
  browser: 'Browser setup'
};

export function InvitationRow({
  invitation,
  events,
  viewer
}: {
  invitation: Invitation;
  events: EventOption[];
  viewer: WorkspaceRole;
}) {
  const { busy, hydrated, message, submit } = useWorkspaceAction();
  const open = invitation.status === 'pending' || invitation.status === 'expired';
  const manage = (action: 'resend' | 'revoke', success: string) =>
    void submit('manage-invite', { id: invitation.id, action }, success);
  return (
    <li className='space-y-2 py-4'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <p className='font-medium break-all'>{invitation.email}</p>
        <span className='text-sm'>
          {statusNames[invitation.status]} · {roleNames[invitation.role]}
        </span>
      </div>
      {invitation.role === 'STAFF' && (
        <p className='text-muted-foreground text-sm'>
          {describeGrants(invitation.grants, events) || 'Awaiting event assignment'}
        </p>
      )}
      {open && canManageRole(viewer, invitation.role) && (
        <>
          <p className='text-muted-foreground text-sm'>
            {deliveryNames[invitation.delivery]} · Expires {invitation.expires}
          </p>
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              disabled={busy || !hydrated}
              variant='outline'
              onClick={() => manage('resend', 'Invitation resent.')}
            >
              Resend
            </Button>
            <Button
              size='sm'
              disabled={busy || !hydrated}
              variant='ghost'
              onClick={() => manage('revoke', 'Invitation revoked.')}
            >
              Revoke
            </Button>
          </div>
        </>
      )}
      <FormMessage>{message}</FormMessage>
    </li>
  );
}
