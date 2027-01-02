# Attendee records

Open **Settings → Attendees** as an owner or admin. Add a profile with a first name and email. Phone numbers are optional and stored with the country code. A company can be linked to an existing company record or entered as text.

## Registrations and access

- From the profile, choose **Register**. From an event, choose **Event attendees → Add from Directory** to select one existing profile. Confirm the event, source and answers. **History** shows the details recorded at registration.
- Owners and admins manage the directory, photos, internal notes, merges and file transfers. The **Attendee management** grant lets staff register new people and view and cancel registrations for that event. Refer an existing email to an administrator. Check-in staff can search names and see registration status. Sales access alone grants no attendee access.
- The database allows one active registration per event and profile. Cancellation retains the original answers and permits a new registration. Edits and merges leave registration snapshots unchanged.
- An email match uses trimmed, lowercased text and preserves dots and plus tags. Staff cannot set verification. Public registration for free tickets confirms control of the email with a code before it reuses a profile, and never changes that profile. Changing the email clears verification and marketing consent.

## Duplicate profiles

Select two profiles and choose **Merge 2 Selected**. The first selection survives. Choose conflicting values before confirming. Notes, history, registrations and tags carry over. Old profile links redirect to the survivor. Different verified addresses or active registrations at the same event block merging. A verified address must survive. Consent cannot transfer across addresses.

## File transfers

Download the sample from **Import**. CSV and the first XLSX sheet accept up to 500 data rows and 5 MB per upload. Use the template headers, international phone numbers and full social URLs. Separate tags and social links with a vertical bar. To keep a vertical bar inside a value, write the field as a JSON array of strings; exports do this only when needed. Preview skips invalid rows, duplicate emails and likely duplicates by phone or name and company. Import rechecks the preview and creates new records only. It grants no marketing consent.

Exports include all profiles matching the directory filters, across pages. They omit internal notes, photos, verification, consent and event records. CSV escapes spreadsheet formula prefixes. XLSX preserves text values.

Open the event’s **Tickets** workspace to configure ticket types and issue one active ticket per attendee. Cancelling a registration voids its active ticket, unless the event keeps cancelled places until staff releases them. Visitors can register themselves for free tickets when the event turns on public registration. Payments and attendee communications are reserved for later phases.
