// Shared by server and client code. Keep zod and server imports out so pages ship less JavaScript.
import type { EventDetails } from './event-types';

export const organizationId = 1;
export const dashboard = '/admin/dashboard';
export const workspaceHome = dashboard + '/overview';

export const eventAreas = [
  'overview',
  'leads',
  'companies',
  'deliverables',
  'check-in',
  'attendees',
  'tickets'
] as const;
export type EventArea = (typeof eventAreas)[number];
export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'STAFF';
export type EventPermission = 'SALES' | 'CHECK_IN' | 'ATTENDEES';
export type Grant = { eventId: string; permission: EventPermission };
export type WorkspaceEvent = Pick<
  EventDetails,
  'id' | 'name' | 'slug' | 'status' | 'city' | 'startDate' | 'endDate' | 'logoUrl'
> & { canManage: boolean; areas: EventArea[] };
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';
export type DeliveryState = 'sent' | 'sending' | 'unconfirmed' | 'browser';

export const roleNames: Record<WorkspaceRole, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  STAFF: 'Staff'
};
export const permissionLabels: Record<EventPermission, string> = {
  SALES: 'Sales',
  CHECK_IN: 'Check-in',
  ATTENDEES: 'Attendee management'
};

export function eventPath(id: string, area?: EventArea) {
  return dashboard + '/events/' + id + (area ? '/' + area : '');
}

export function eventEditPath(id: string) {
  return eventPath(id) + '/edit';
}

export const newEventPath = dashboard + '/events/new';

export function managesWorkspace(role?: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

/** Owners manage admins and staff. Admins manage staff. Nobody manages the owner. */
export function canManageRole(actor: WorkspaceRole, target: WorkspaceRole): boolean {
  if (target === 'OWNER') return false;
  return actor === 'OWNER' || (actor === 'ADMIN' && target === 'STAFF');
}

export function eventAreasFor(role: WorkspaceRole, grants: EventPermission[]): EventArea[] {
  if (managesWorkspace(role)) return [...eventAreas];
  const areas: EventArea[] = [];
  if (grants.includes('SALES')) areas.push('leads', 'companies', 'deliverables');
  if (grants.includes('CHECK_IN')) areas.push('check-in');
  if (grants.includes('ATTENDEES') || grants.includes('CHECK_IN')) areas.push('attendees');
  if (grants.includes('ATTENDEES')) areas.push('tickets');
  return areas;
}

export const auditLabels = {
  'ticket.changed': 'Tickets changed',
  'form.changed': 'Registration form changed',
  'form.submitted': 'Registration form submitted',
  'form.answers-viewed': 'Registration answers filtered',
  'attendee.changed': 'Attendee changed',
  'attendee.registration': 'Registration changed',
  'attendee.merge': 'Attendees merged',
  'attendee.import': 'Attendees imported',
  'attendee.export': 'Attendees exported',
  'sales.pipeline': 'Sales pipeline changed',
  'sales.deal': 'Sales deal changed',
  'organization.created': 'Organization set up',
  'organization.updated': 'Organization settings updated',
  'email.template_saved': 'Email template saved',
  'email.template_restored': 'Default email template restored',
  'email.configured': 'SMTP settings saved',
  'email.disconnected': 'SMTP disconnected',
  'email.verification_required': 'Email verification required',
  'email.verification_optional': 'Email verification turned off',
  'event.created': 'Event created',
  'event.updated': 'Event updated',
  'invitation.created': 'Invitation created',
  'invitation.resent': 'Invitation resent',
  'invitation.revoked': 'Invitation revoked',
  'invitation.accepted': 'Invitation accepted',
  'company.created': 'Company created',
  'company.updated': 'Company updated',
  'company.archived': 'Company archived',
  'company.restored': 'Company restored',
  'company.contact_changed': 'Company contact changed',
  'company.event_linked': 'Company linked to event',
  'company.event_updated': 'Company event link updated',
  'company.interaction_logged': 'Company interaction logged',
  'package.created': 'Sponsorship package created',
  'package.updated': 'Sponsorship package updated',
  'package.archived': 'Sponsorship package archived',
  'package.restored': 'Sponsorship package restored',
  'package.reordered': 'Sponsorship packages reordered',
  'company.package_assigned': 'Sponsorship package assigned',
  'company.package_cancelled': 'Sponsorship assignment cancelled',
  'company.delivery_updated': 'Sponsorship delivery updated',
  'company.sponsorship_recorded': 'Sponsorship transaction recorded',
  'membership.created': 'Member added',
  'membership.updated': 'Role or event access changed',
  'membership.removed': 'Member removed',
  'api_key.created': 'API key created',
  'api_key.revoked': 'API key revoked',
  'auth.signed_in': 'Signed in',
  'auth.password_reset': 'Password reset'
} as const;
export type AuditAction = keyof typeof auditLabels;
