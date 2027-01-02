import 'server-only';
import type { Group, Operation } from './define';
import { activityGroup, keyGroup, organizationGroup } from './operations/account';
import { attendeeGroup } from './operations/attendees';
import { companyGroup } from './operations/companies';
import { deliverableGroup } from './operations/deliverables';
import { eventCompanyGroup } from './operations/event-companies';
import { formGroup, formTemplateGroup } from './operations/forms';
import { eventGroup } from './operations/events';
import { publicGroup } from './operations/public-website';
import { registrationGroup } from './operations/registrations';
import { reservationGroup } from './operations/reservations';
import { salesGroup } from './operations/sales';
import { agreementGroup, packageGroup } from './operations/sponsorship';
import { teamGroup } from './operations/team';
import { ticketGroup, ticketTypeGroup } from './operations/tickets';

/** Every endpoint that needs a key. Routing, the docs pages and openapi.json all read this. */
export const keyedGroups: Group[] = [
  keyGroup,
  organizationGroup,
  eventGroup,
  ticketTypeGroup,
  ticketGroup,
  reservationGroup,
  registrationGroup,
  formGroup,
  formTemplateGroup,
  attendeeGroup,
  companyGroup,
  eventCompanyGroup,
  packageGroup,
  agreementGroup,
  deliverableGroup,
  salesGroup,
  teamGroup,
  activityGroup
];

/** The order of the reference pages. */
export const documentedGroups: Group[] = [...keyedGroups, publicGroup];

export const isPublicGroup = (group: Group) => group.id === publicGroup.id;

export function findDocs(groupId: string, operationId: string) {
  const group = documentedGroups.find((item) => item.id === groupId);
  const operation = group?.operations.find((item) => item.id === operationId);
  return group && operation ? { group, operation } : null;
}

const routes = keyedGroups
  .flatMap((group) =>
    group.operations.map((operation) => {
      const segments = operation.path.split('/').slice(1);
      const literals = segments.filter((segment) => !segment.startsWith('{')).length;
      return { group, operation, segments, literals };
    })
  )
  // A fixed segment such as /attendees/export beats a placeholder in the same place.
  .toSorted((a, b) => b.literals - a.literals);

export type Route = { group: Group; operation: Operation; params: Record<string, string> };

export function matchRoutes(segments: string[]): Route[] {
  return routes
    .filter(
      (route) =>
        route.segments.length === segments.length &&
        route.segments.every((part, index) => part.startsWith('{') || part === segments[index])
    )
    .map(({ group, operation, segments: pattern }) => ({
      group,
      operation,
      params: Object.fromEntries(
        pattern.flatMap((part, index) =>
          part.startsWith('{') ? [[part.slice(1, -1), segments[index]!]] : []
        )
      )
    }));
}
