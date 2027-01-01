# Companies API

The signed-in Companies API shares profiles across an organization's events. The application uses two route prefixes.

| Prefix | Access |
| --- | --- |
| `/api/companies/` | Owner and Admin |
| `/api/events/{eventId}/companies/` | Owner, Admin, or Sales staff with a Sales grant for that event |

Writes require a same-origin request with `X-ExpoOS-Request: 1`. Send JSON except for logo uploads. Collections return `items` and may include `nextCursor`. Pass that cursor as `after` with the same filters. Validation failures return 400. Stale revisions and write conflicts return 409. Reload the affected record before retrying.

## Organization operations

| Method and operation | Inputs |
| --- | --- |
| GET `list` | Optional `q`, `industry`, `country`, `eventId`, `managerId`, `status` (`active`, `archived`, or `all`), `after` |
| GET `managers` | Optional member-name `q` and `after` |
| GET `profile` | `companyId`. Returns profile, billing details, manager, and event links. A manager with `removedAt` or `user.disabled` needs reassignment. |
| GET `contacts` | `companyId`, optional `status` (`active` or `archived`) and `after` |
| GET `activity`, `sponsorship` | `companyId`, optional `after`. Activity includes global and event entries. |
| POST `create`, `update` | Full profile with required `name` and optional `website`, `industry`, `country`, `email`, `whatsapp`, `billingName`, `billingTaxId`, `billingEmail`, `billingAddress` (Address 1), `billingCountry`, `billingCity`, `billingPostalCode`, `managerId`. Update also requires `companyId` and `revision`. |
| POST `create-with-logo` | Multipart `details` (JSON create payload) and `logo` (image file). |
| POST `archive` | `companyId`, `revision`, `archived` |
| POST `create-contact`, `update-contact` | `companyId`, `name`, optional `title`, `email`, `whatsapp`. Update also requires `contactId` and `revision`. |
| POST `archive-contact` | `companyId`, `contactId`, `revision`, `archived` |
| POST `log-interaction` | `companyId`, `channel`, `summary`, optional `contactId` and `occurredAt` |

A company save returns `{ saved: true, company: { id, revision } }` or `{ saved: false, duplicates }`. On intentional creation of a separate record, submit again with `allowDuplicate: true`. Profile and contact updates replace their editable fields. Optional empty fields clear the previous value. Older clients that omit the three additional billing address fields leave those fields alone. On creation, `contacts` can contain the same fields as `create-contact` without `companyId`. Company, contacts, and optional logo are written in one transaction. A duplicate warning leaves all three unsaved. For a national WhatsApp number, send `whatsappCountry` as the two-letter country code alongside `whatsapp`. Full numbers with a leading `+` are also accepted. Responses use international format.

## Event operations

| Method and operation | Inputs |
| --- | --- |
| GET `sponsors` | Optional `q` and `after`. Lists sponsors, dual-role companies and companies with active package agreements. Includes confirmed package names and units. |
| GET `list`, `search` | Optional `q` and `after`. List returns companies already linked. Search returns company name, website domain, ID, and any existing link in this event. |
| GET `profile`, `activity` | `companyId`, plus optional `after` for activity. Returns linked company identity, assigned contacts, or this event's activity. |
| POST `link` | `companyId`, `role` (`SPONSOR`, `EXHIBITOR`, or `BOTH`), and the link's `revision` for a role change. Repeating the current role returns the existing link. Removing a sponsorship role requires Owner or Admin access. |
| POST `log-interaction` | Same fields as the organization operation. Accepts an ISO datetime with offset and channels `NOTE`, `EMAIL`, `WHATSAPP`, `CALL`, `MEETING`, and `OTHER`. Author comes from the session. |
| POST `assign-contacts` | Owner or Admin. Send `companyId`, link `revision`, and full `contactIds` array. |
| POST `record-payment` | Owner or Admin. The company must be a sponsor, or an exhibitor holding a package; refunds of money already received need no package. Send `companyId`, client-generated UUID `requestId`, `currency`, positive decimal string `amount`, `paidOn` (YYYY-MM-DD), optional `reference`, and `receiptId` for a refund. |
| GET `receipts` | Owner or Admin. Send `companyId`, `currency`, and optional `after` to list receipts for this event and currency. |
| GET `sponsorship` | Owner or Admin. Send `companyId` and optional `after`. The organization operation returns lifetime totals, while this operation returns event totals. |

Payment totals are exact decimal strings by currency. Refund amounts are negative in responses. Reuse the original `requestId` when retrying a payment with the same fields.

## Logos

`POST /api/companies/logo/{companyId}` accepts multipart `revision` and `file`, or `revision` and `remove=1`. Owners and Admins can upload still JPEG, PNG, or WebP files up to 5 MB. Render the returned `logoUrl`. Event responses include an event-scoped URL that requires access to the linked event.

## Sponsorship packages

Use the event Companies prefix. Owners and admins manage the catalogue, confirm agreements and cancel them. Marking a sales deal Lost cancels its agreement too. Staff with this event's Sales grant can read packages and agreements. Only the assigned owner or a workspace administrator can update delivery. Any linked company can hold packages, including exhibitors. An exhibitor holding a package can have payments recorded for it.

| Method and operation | Inputs |
| --- | --- |
| GET `packages` | Returns event currency and ordered items including archived offers, assigned units and remaining units (null for unlimited). |
| POST `save-package` | Send `name`, optional `description`, event `currency`, decimal string `price`, `capacity` (positive integer or null), ordered `benefits` and `deliverables` arrays. Each list takes up to 50 lines. Include `packageId` and `revision` together on update. On create, send a `requestId` (20–40 lowercase letters or digits, such as a UUID without hyphens) and reuse it on a retry; it becomes the package ID. |
| POST `archive-package` | `packageId`, `revision`, `archived`. Reprice archived offers before restoring if the event currency changed. |
| POST `reorder-packages` | `source` and `target` objects with `packageId`, `position`, and `revision`, plus `catalogueVersion` from GET `packages`. Moves source to target's position; a stale catalogue returns 409. Reordering changes positions only, not revisions. |
| GET `assignments` | `companyId`. Returns locked terms, totals and delivery progress, including cancelled agreements. |
| POST `assign-package` | `companyId`, `packageId`, package `revision`, positive integer `units`, decimal string `unitPrice`, UUID `requestId`. Reuse the same UUID for a retry. |
| POST `update-delivery` | `assignmentId`, assignment `revision`, `deliverableId`, absolute integer `completed` between zero and the agreed quantity. |
| POST `cancel-package` | `assignmentId`, assignment `revision`. Releases units and freezes progress. |

Each line has a label, positive integer quantity and optional unit. Assignment quantities include the unit multiplier. Writes return `{ saved: true }`. Reload after a write or conflict. Catalogue edits never rewrite agreements. Confirmations and cancellations never create payments or refunds.


## Deliverable workflow

Each deliverable on `save-package` accepts `department`, `ownerId` (active membership), and either `deadline` (YYYY-MM-DD) or `deadlineOffsetDays` (signed days from event start). Drafts may omit defaults. Confirmation requires complete defaults and resolves the calendar date once.

Use `/api/events/{eventId}/deliverables` with the same signed-in, same-origin request rules. GET returns the visible items and the current date in the event timezone. Only workspace owners and admins receive the member picker list. Attachments and history are private to the assigned member and workspace administrators.

POST includes the delivery `id`, its own `revision` and an `action`. Reload on a 409 conflict.

| Action | Additional fields |
| --- | --- |
| assign | department, ownerId, deadline. Owner/admin only. |
| progress | status (PENDING, IN_PROGRESS, CONFIRMED or COMPLETED), completed count. Full quantity requires COMPLETED. |
| upload | Multipart file and UUID requestId. PDF, JPEG or PNG up to 5 MB, 20 per item. Download via GET with file set to the attachment ID. |
| submit | Requires completed work and locks progress during review. |
| approve or reject | Owner/admin only. Rejection requires a note and returns work to IN_PROGRESS. |

Cancelled agreements and archived companies are read-only. The older update-delivery operation uses agreement revision and applies the same progress locks.
