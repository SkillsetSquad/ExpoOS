// Shared by server and client code. Keep zod and server imports out.

export const resources = {
  organization: { label: 'Organization', write: true, allEventsOnly: false },
  events: { label: 'Events', write: true, allEventsOnly: false },
  tickets: { label: 'Tickets', write: true, allEventsOnly: false },
  companies: { label: 'Companies', write: true, allEventsOnly: false },
  sponsorship: { label: 'Sponsorship', write: true, allEventsOnly: false },
  sales: { label: 'Sales CRM', write: true, allEventsOnly: false },
  deliverables: { label: 'Deliverables', write: true, allEventsOnly: false },
  forms: { label: 'Registration forms', write: true, allEventsOnly: false },
  attendees: { label: 'Attendees', write: true, allEventsOnly: false },
  team: { label: 'Team', write: true, allEventsOnly: true },
  activity: { label: 'Activity log', write: false, allEventsOnly: true }
} as const;

export type Resource = keyof typeof resources;
export type Access = 'read' | 'write';
export type Scope = `${Resource}:${Access}`;

export const resourceIds = Object.keys(resources) as Resource[];

export const allScopes = resourceIds.flatMap((resource): Scope[] =>
  resources[resource].write ? [`${resource}:read`, `${resource}:write`] : [`${resource}:read`]
);

/** Write access includes read access. */
export function grants(scopes: readonly string[], resource: Resource, access: Access) {
  return scopes.includes(`${resource}:write`) || scopes.includes(`${resource}:${access}`);
}

export const requestsPerMinute = 600;
export const apiBasePath = '/api/v1';
