# ExpoOS

**The open-source operating system for events.**

## Why we built ExpoOS

When we started organizing [Funded Expo](https://fundedexpo.com), we expected to pick an event management platform and get back to planning the event. Then we saw the prices.

Every commercial option we looked at cost more than we could justify for our event. We were happy to pay for good software. What frustrated us was how much of the event budget we’d have to spend just to get the tools our team needed.

We looked at self-hosted software. We explored ways to piece together a system from other tools. None of the alternatives worked well enough for us, so we decided to build our own.

We’re building ExpoOS in the open because the next team facing that same decision should have a better starting point. If you’re organizing an event, you can run ExpoOS yourself, adapt it to the way your team works, and share what you learn along the way.

## Where we are today

ExpoOS is in early development. Here’s what works today.

- First-owner signup in the browser, invitation-only signup for teammates, email and password sign-in, and password recovery
- Two-factor authentication with an authenticator app and recovery codes
- Account security settings, including the ability to sign out on other devices
- One organization per installation with multiple events, currency and timezone defaults, and an activity log
- Team invitations and event-specific permissions for Sales and Check-in staff
- Event profiles with a logo and banner, and a public read-only API for your event website
- An integration API with revocable keys, limited to the events and permissions you choose, with a built-in reference
- A company directory shared across events, with contacts and interaction history
- Event Sales CRM with customizable deal stages, Kanban and list views, follow-ups and private attachments
- Sponsorship packages, proposals and inventory, with separate payment and refund records
- Sponsor deliverables with assignees, deadlines, private evidence files and approvals
- Event ticket categories and types, staff issuance, approval queues, and public ticket discovery
- Capacity limits for the event, each day and set-aside allocations, temporary reservations, low-stock warnings, and public registration for free tickets
- A protected dashboard with a collapsible sidebar, command search, and light, dark, and system themes

### Working with tickets

Open **Tickets** in an event to configure types, pricing, sales windows, visibility and inventory. Staff attach one active ticket to each named attendee, including complimentary issuance of paid ticket types.

Published and live events have a catalogue at `/events/{slug}/tickets` and a public JSON list at `GET /api/public/events/{slug}/tickets`. Share private links and access codes from **Credentials**.

### Capacity and reservations

Ticket inventory is how many of one type you will issue. Capacity is how many people the event can take. Set the limits in the **Capacity** panel under **Tickets**. An empty limit means no limit.

- **Total registrations** counts everyone registered, across all days.
- **Venue capacity per day** applies to each event day, and any day can have its own figure. A pass uses a place on every event day it is valid for. A registration without a ticket uses all of them.
- **Allocations** set places aside, for example for sponsors, staff, speakers or reserved seats. Count each one per day or for the whole event, and pick it on the ticket types that draw from it. Other tickets cannot use those places. One allocation can also take the registrations that have no ticket.

Complimentary tickets count like any other. Requests waiting for approval take no place until approved.

A reservation holds one ticket for one person while they finish checking out. It lasts 10 minutes unless you change it, and the place is free again once it expires or is released. When a registration is cancelled, its place is freed right away, or kept until staff releases it if you choose that.

Owners, admins and the event manager are emailed when the event, a day, an allocation or a ticket type runs low or sells out. This needs outgoing email.

Turn on **Public registration for free tickets** to let visitors register from the catalogue. It is off by default and needs outgoing email. It covers open, free ticket types that need no approval and can be taken one at a time, including hidden and access-code types for visitors who hold the link or code. Visitors confirm their email address with a code before they are registered, and the ticket code is sent only by email. Online payments are not built: to sell paid tickets from your own checkout, reserve and confirm them through the integration API with your payment reference.

### Working with deals

Open **Sales CRM** inside an event. Owners, admins and staff with Sales permission see all its deals. Owners, admins and staff with Sales permission can be assigned deals, and **My Deals** filters by the assigned salesperson. Sales staff can create a basic company and contact here or link an existing company. Only owners and admins can override a duplicate warning or change pipeline settings.

A proposal captures the catalogue price and negotiated unit price. An owner or admin can confirm an agreement early or mark a package deal Won to reserve inventory and create its deliverables in one step. Sales staff can mark package deals Won once confirmed. Closing a deal stops its reminders and leaves payments unchanged. Marking a deal Lost also releases its confirmed package, so only an owner or admin can do that. Record receipts and refunds separately in Companies.

Follow-ups appear in the app using the event timezone. Deal attachments accept PDF, JPEG and PNG files up to 5 MB each. They are stored in PostgreSQL and included in database backups.

### Sponsor deliverables

Set a department, team member and deadline for each package deliverable before confirming it. Use a fixed date or an offset from the event start. Confirmation freezes dates and quantities, so rescheduling the event or editing the catalogue leaves existing commitments intact.

Open **Deliverables** inside the event. Owners and admins can assign work and review submissions. Sales can view the event list. Other team members see only their own assignments, without needing Sales access. Assignees and workspace administrators can attach private PDF, JPEG and PNG evidence, record progress and submit completed work. Owners and admins can approve or request changes with a reason. Work that is in review or approved is locked. Unfinished items past their deadline are marked overdue, based on the event timezone.

Each deliverable holds up to 20 evidence files of 5 MB each. They are stored in PostgreSQL and included in database backups. Older deliveries keep their recorded quantities and require an administrator to fill in any missing assignment details.

## Where we’re headed

Our long-term goal is to run events with **10,000+ attendees** on ExpoOS. We want to support the whole event, from opening registration and coordinating exhibitors to checking people in and printing badges when the doors open.

One question we want to design around is what happens when thousands of people arrive in the same hour. Can volunteers find a registration quickly, correct a name, and get someone through the door without holding up the line?

Those event workflows and that scale are still ahead of us. We haven’t tested ExpoOS at 10,000 attendees yet.

### Pending

- Ticket waitlisting
- Online ticket payments
- Filtering capacity movement history by day. Registration entries don't record which days they cover.

## Run locally

You’ll need Node.js 22, Bun, and a dedicated PostgreSQL database.

1. Install dependencies and create your local configuration.

   ```sh
   bun install --frozen-lockfile
   cp .env.example .env
   ```

2. Set `DATABASE_URL` in `.env` to your PostgreSQL connection string. Generate a private secret and put it in `BETTER_AUTH_SECRET`.

   ```sh
   openssl rand -hex 32
   ```

3. Apply the database migrations and start the app.

   ```sh
   bun run db:deploy
   bun run dev
   ```

4. Open [ExpoOS](http://localhost:3521). On a new installation, enter your name, email, password, and organization name in **Create your account**. The first person to submit the form becomes the owner and goes straight to the dashboard.
5. Use **Events** to add an event, **Team** to invite teammates, and **Activity** to review changes. Once an owner exists, new accounts require an invitation. You can change the default currency and timezone on **Organization**.

### Upgrading an existing installation

Apply the database migrations with `bun run db:deploy` and regenerate the Prisma client with `bun run db:generate` before building. Restart the app with the new release. Existing organizations and owner accounts keep their access. Before confirming an existing sponsorship package or marking its deal Won, give each of its deliverables a department, team member and deadline.

Team members keep their accounts and credentials. Invite their existing email addresses from **Team**. Owners and admins can access all events. Only the owner manages Admin access. Removing or demoting an admin revokes the pending invitations they sent. Staff can have Sales, Check-in, or both for each assigned event. New events start with the organization currency and timezone. Change them per event in **Events**. Owners and admins can assign one active team member as event manager. That person can manage the event, its targets, branding and publication, and use its operational areas. A staff event manager also needs an explicit Sales grant for that event to access its Companies area. Only owners and admins can create events or change the assignment. Removing the assignment preserves separate Sales and Check-in permissions.

### Event profiles and external websites

Choose a logo and banner while creating an event. The editor previews them immediately and stores them when you save. Uploads accept still PNG, JPEG and WebP files up to 5 MB and 24 megapixels each. Optimized WebP files live in PostgreSQL and are included in database backups.

Publish an event with both dates set to expose its profile. The first Published or Live save locks the slug permanently. External websites can read `GET /api/public/events/{slug}` without a login. The JSON includes name, slug, status, country, city, venue, startDate, endDate, timezone, currency, logoUrl and bannerUrl. Dates use YYYY-MM-DD; both can be null on visible Completed or Cancelled profiles. Missing images return null URLs. Attendance goals, financial targets and staff information stay private.

Draft and Planning return 404 for both the profile and its images. Completed and Cancelled remain visible only for previously published or live events. The API permits cross-origin reads and requests no caching. A website consuming the API should handle missing or withdrawn events.

### Connect other systems

Owners and admins create keys under **API** in the dashboard. Each key works for all events or only the ones you select, with read or write permission per area. The key is shown once. Your server sends it with each request.

```sh
curl "http://localhost:3521/api/v1/me" \
  -H "Authorization: Bearer $EXPOOS_API_KEY"
```

**API → Reference** lists every endpoint with its parameters, an example request and the response. The same list is available as `GET /api/v1/openapi.json`. Keys limited to some events cannot read the shared company and attendee directories, the team or the activity log. A key is revoked when the person who created it is no longer an admin. Each key allows 600 requests a minute. Keys are for servers: never put one in a web page or mobile app.

### Email and production settings

The first owner can sign up and sign in before email is configured. For a fresh server, restrict access at the reverse proxy to the installer until the owner has registered, then open the instance to its intended users.

After signing in as the owner, open **Organization → Email**. Enter the public SMTP hostname, account credentials, and an authorized sender address. Choose STARTTLS on port 587 or TLS on port 465. **Verify and save** checks the connection and login. **Send test email** sends a message to the owner's account address. Check that inbox to confirm delivery.

Open **Organization → Email → Email templates** to edit the subject and message for team invitations, verification, password resets, and SMTP tests. Use the visual editor or HTML source and preview the result with sample data. Variables such as `{{firstname}}` and `{{organizationname}}` are filled in when sending. You can move or rename required action buttons. ExpoOS supplies their links.

Email verification is required for invited users by default. The owner can change it in the same panel. Invitees still need an invitation for their address when verification is off. Turning verification back on signs out unverified team members until they verify their address or complete an emailed password reset.

When upgrading from the ZeptoMail API, apply the database migration and save SMTP settings in the dashboard before resuming email delivery. The release replaces the `ZEPTOMAIL_*` and `AUTH_DISABLE_EMAIL_VERIFICATION` environment settings. Review the dashboard verification policy if the previous installation used the override. If you rotate `BETTER_AUTH_SECRET`, enter the SMTP password again to encrypt it with the new key.

For production, set `BETTER_AUTH_URL` to the exact HTTPS origin of your deployment. Sign-in rate limits count requests by the `X-Real-IP` header, so your reverse proxy must overwrite that header with the client address, and the app port must not be reachable except through the proxy. Otherwise a client can send its own value and avoid the limits. Public registration limits attempts and open reservations by the same header.

Each address can receive at most five invitation emails an hour from **Team**.

## Help build ExpoOS

We welcome contributions from event organizers, developers, and companies running events of their own.

- **Organizers and event staff** — Open an issue describing a problem you’ve faced. Tell us how many people attended, what your team was trying to do, and where things slowed down.
- **Developers** — Fork the repository, make your changes, and open a pull request. Include the problem you solved and how you tested it. Run `bun run check` for lint, type checks, and tests, and `bun run build` for a production build.
- **Teams using ExpoOS** — If you build something another event could use, please send it back as a pull request so we can review it and merge it into ExpoOS.

See the [contributor guide](CONTRIBUTING.md) for issue reports, local development, and pull requests. For larger changes, start a discussion in an issue so we can work out the approach together.

## Credits and license

ExpoOS is built by **Ajay Pathak**, **[The Trusted Prop](https://thetrustedprop.com)**, **[Funded Expo](https://fundedexpo.com)**, and **Team Skillset Squad**.

Thank you to **[Kiran (Kiranism)](https://github.com/Kiranism)**, the original author of the shadcn dashboard theme we used as the foundation for ExpoOS.

ExpoOS is open source under the [MIT License](LICENSE). You can self-host it, modify it, use it commercially, and share your own version. Keep the copyright and permission notices in copies or substantial portions of the software as the license requires.

If you’re comfortable giving us a public credit, a simple **“Powered by ExpoOS”** on your event website or in your app would mean a lot to us. That public credit is entirely optional.
