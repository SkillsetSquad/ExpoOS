# ExpoOS project guidance

ExpoOS is MIT-licensed, self-hostable event management software. It grew out of organizing Funded Expo and is designed for different organizers and events. Use the [README](README.md) to check what ships today and what is on the roadmap. Registration, exhibitor coordination, check-in, and badge printing are planned, and the 10,000-attendee target has yet to be validated.

## Work in this repository

- Keep event-specific branding, dates, and operating rules configurable when adding event features.
- Keep routes and layouts in `src/app`, feature logic in `src/features`, and shared UI in `src/components`. Reuse the existing components and theme tokens in `src/styles`.
- Keep authentication, authorization, and database access on the server. Follow the existing authentication and route patterns in `src/features/auth` and `src/server`.
- Keep Prisma schema changes and their migrations together under `prisma`. Use a dedicated local database for development and verification. Put example values in `.env.example` and keep real credentials in local environment configuration.
- Always run pending Prisma migrations on the intended local development or test database with `bun run db:deploy` before verifying a workflow that depends on them. After authoring a migration, run it locally and confirm with `bun --bun run prisma migrate status` before reporting the work complete. Run migrations on a production database only when the user authorizes that deployment.
- Use Bun and update `bun.lock` when changing dependencies.
- Use Context7 for current library, framework, SDK, API, CLI, and cloud service documentation. Resolve the library ID unless it was supplied, select the version that matches the project, and query with the full question.

## Build the interface

Read [DESIGN.md](DESIGN.md) before adding or changing a page, and follow it. In particular:

- Use the pickers in `src/components/ui`: `select` for short fixed lists, `search-select` for long lists such as currencies or members, `suggest-input` for free text with suggestions such as country, and `date-picker` for dates. Don't add a native `<select>`, `<datalist>` or date input, and don't build another dropdown. For a time of day, use `Input` with `type='time'`.
- Label `SearchSelect`, `SuggestInput` and `DatePicker` by wrapping them in `Field` from `src/features/workspace/components/forms.tsx`. Don't rely on `aria-*` props: the pickers drop the ones they don't declare, and TypeScript won't warn you. `Select` also takes `id` and `aria-label`.
- Use theme color tokens, not raw palette classes such as `text-teal-600` or `bg-amber-100`.
- Keep touch targets at least 44px. Use the default `Button` size, because `sm`, `xs` and `icon-sm` stay small on touch screens.
- Confirm actions with `ConfirmDialog` from `src/components/ui/confirm-dialog.tsx` and show errors on the page with `role='alert'`. Don't use `window.confirm` or `alert`.
- Head dashboard pages with `PageShell` or `PageHeader`. Headings inside panels and sheets are `text-base font-semibold`, not uppercase.
- Give a new sidebar entry an icon that no other entry uses.

## Integration API

Other systems call `/api/v1` with an API key. Each endpoint is defined once, and that definition drives the route, its page under **API → Reference** in the dashboard, and `/api/v1/openapi.json`. Don't add route files under `src/app/api/v1` or hand-write reference pages.

The reference is always structured as **resource group → operation → the API and its docs**. For example: Events → Get an event → `GET /events/{eventId}` with its permission, parameters, example request, response and errors.

When you add or change a dashboard feature, add or update its endpoints in the same change. Sign-in and account security, first-owner setup, invitation acceptance and API key management stay out of the API.

### Add or change an endpoint

1. Define it in `src/features/api/operations/`, in the group for its resource. Register a new group in `keyedGroups` in `src/features/api/registry.ts`, and a new permission in `src/features/api/scopes.ts`.
2. Fill in the definition:
   - `id` is a lowercase slug such as `get-event`. `title` is "Verb a noun", such as "Get an event".
   - `path` uses plural nouns. Event data goes under `/events/{eventId}/…`. An action that isn't a plain create, update or delete is `POST …/{recordId}/verb`.
   - `access` is `read` or `write`.
   - `summary` is one sentence. Put rules a caller must know in `notes`.
   - `query` and `body` list every accepted field with its type, whether it is required, and a description. Other fields are rejected.
   - `example` and `response` use realistic values and the IDs in `sample`. `response` has the same field names and types as a real response.
   - `errors` lists the failures particular to this endpoint.
   - `run` calls the feature service with `userId`, so the API follows the same rules as the dashboard.
3. Protect the data:
   - A path with `{eventId}` accepts keys that include that event, so `run` must check that any child record belongs to it. Other paths accept only all-events keys. Use `reach: 'any'` only when `run` limits the result to `key.eventIds`.
   - Data shared between events, such as the company directory and attendee profiles, stays out of reach of event-limited keys, even on an event path. Set `reach: 'all-events'`, or check `key.allEvents` in `run`, and add a case to the restriction test.
   - Choose response fields explicitly, so a new database column is not published by accident.
   - File and image URLs in responses point to `/api/v1`.
   - Updates take `revision`. Actions that add a record someone could duplicate by retrying, such as a payment, take `requestId`.
4. Call it in the walkthrough in `tests/api.db.test.ts`. The test fails on an endpoint it never called or a response that differs from its documented example. Database tests run only when `TEST_DATABASE_URL` names a migrated database ending in `_test`.

## Verify changes

- Run `bun run check` for lint, type checks, and tests after code changes. Run `bun run build` when a change could affect the production build.
- For user-facing changes, verify the affected workflow in the app on port `3521`. For changes to signed-in workflows, exercise them with a local account.
- For documentation changes, verify local links, paths, and commands against the repository. See [CONTRIBUTING.md](CONTRIBUTING.md) for pull request guidance.
