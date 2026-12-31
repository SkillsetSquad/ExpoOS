# ExpoOS project guidance

ExpoOS is MIT-licensed, self-hostable event management software. It grew out of organizing Funded Expo and is designed for different organizers and events. Use the [README](README.md) to check what ships today and what is on the roadmap. Registration, exhibitor coordination, check-in, and badge printing are planned, and the 10,000-attendee target has yet to be validated.

## Work in this repository

- Keep event-specific branding, dates, and operating rules configurable when adding event features.
- Keep routes and layouts in `src/app`, feature logic in `src/features`, and shared UI in `src/components`. Reuse the existing components and theme tokens in `src/styles`.
- Keep authentication, authorization, and database access on the server. Follow the existing authentication and route patterns in `src/features/auth` and `src/server`.
- Keep Prisma schema changes and their migrations together under `prisma`. Use a dedicated local database for development and verification. Put example values in `.env.example` and keep real credentials in local environment configuration.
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

## Verify changes

- Run `bun run check` for lint, type checks, and tests after code changes. Run `bun run build` when a change could affect the production build.
- For user-facing changes, verify the affected workflow in the app on port `3521`. For changes to signed-in workflows, exercise them with a local account.
- For documentation changes, verify local links, paths, and commands against the repository. See [CONTRIBUTING.md](CONTRIBUTING.md) for pull request guidance.
