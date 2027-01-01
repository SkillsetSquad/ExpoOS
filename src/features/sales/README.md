# Event Sales API

All operations use `/api/events/{eventId}/sales/{operation}`. The signed-in user must be an owner, an admin or an active member with Sales access to that event. The server repeats this check inside each transaction. Use same-origin writes with `X-ExpoOS-Request: 1`. Send JSON except for uploads.

## Read operations

| GET | Result |
| --- | --- |
| `pipeline` | The event's ordered stages, reasons, eligible salespeople and all visible deals. See the Pipeline type in [api.ts](api.ts). |
| `details?id=…` | One deal's activity and attachment metadata. |
| `download?id=…` | A private attachment by attachment ID. |
| `search?q=…` | Up to 50 active directory matches with ID, name and domain. |
| `contacts?companyId=…` | Active contacts assigned to this event and company. |

## Write operations

| POST | Fields |
| --- | --- |
| `company` | Name, website, optional contactName and contactEmail, role. Returns company or duplicates. Only owners and admins can set allowDuplicate. |
| `link` | companyId and role. Existing roles are preserved. |
| `save` | Send name, companyId, contactId, salespersonId, currency, value, expectedClose, dueLocal and proposal. Use null for absent optional values. Supply requestId on creation or id and revision for edits. |
| `move` | id, revision, stageId and a reasonId when moving to Lost. Moving to Won with a proposal confirms it atomically unless already confirmed. Only owners and admins may reserve inventory. Moving to Lost cancels a confirmed agreement, which needs an owner or admin. |
| `note` | id, requestId, channel and summary. Also logs an event company interaction. |
| `upload` | Multipart id, requestId and file. Supports PDF, JPEG and PNG up to 5 MB, at most 20 files per deal. |
| `confirm` | Owner or admin. Send id and revision to confirm the saved proposal as a sponsorship agreement. |
| `configure` | Owner or admin. Send version, ordered stages (open only), ordered reasons, and transfers mapping removed occupied stage IDs to retained stage IDs. Each entry has a name and an existing ID when editing. |

Use the same UUID requestId on retries. On HTTP 409 reload the current state and review changes. Times in dueLocal use event-local YYYY-MM-DDTHH:mm. The API returns absolute dueAt timestamps. Clearing a due date completes the pending reminder. Closing a deal ends it without scheduling another when reopened.

Prices are decimal strings. A proposal contains packageId, catalogue revision, units and negotiated unitPrice. The server calculates the total and captures the catalogue price. Subsequent catalogue changes require a refreshed proposal before confirmation. Confirming reserves inventory exactly once per deal. No sales operation writes a payment.
