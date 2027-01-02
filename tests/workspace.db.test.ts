import {
  ticketDashboard,
  ticketList,
  ticketPeople,
  updateTickets
} from '@/features/tickets/dashboard';
import { verifyCredential } from '@/features/tickets/credentials';
import { catalogue, unlockTicket } from '@/features/tickets/public';
import type { TicketForm } from '@/features/tickets/api';
import { readDirectory, saveAttendee, mergeAttendees, addNote } from '@/features/attendees/records';
import { roster, changeRegistration } from '@/features/attendees/registrations';
import { exportDirectory, importDirectory } from '@/features/attendees/transfer';
// Runs against a real PostgreSQL database and is skipped without TEST_DATABASE_URL.
import { listDeliveries, changeDelivery, downloadEvidence } from '@/features/deliverables/service';
import { salesOperation } from '@/features/sales/service';
import type { Pipeline } from '@/features/sales/api';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { startMailFixture, testSmtp, type FixtureMail } from './fixtures/smtp';
import { encryptSmtpPassword, emailSettingsView } from '@/features/email/data';
import {
  changeVerification,
  disconnectSmtp,
  saveSmtp,
  testSmtp as sendSmtpTest
} from '@/features/email/settings';
import { isPublicSmtpAddress, runSmtp } from '@/features/email/smtp';
import { POST as postWorkspace } from '@/app/api/workspace/[operation]/route';
import {
  emailTemplateViews,
  prepareVisualTemplate,
  previewEmailTemplate,
  updateEmailTemplate
} from '@/features/email/template-settings';
import { emailTemplates, templateKinds } from '@/features/email/templates';
import { POST as openInvitation } from '@/app/api/invitations/open/route';
import { POST as postAuth } from '@/app/api/auth/[...all]/route';
import {
  archiveCompany,
  archiveContact,
  companyCursor,
  companyProfile,
  listCompanies,
  listContacts,
  saveCompany,
  saveContact
} from '@/features/companies/directory';
import {
  assignEventContacts,
  eventCompanies,
  eventCompany,
  listInteractions,
  logInteraction,
  saveParticipation
} from '@/features/companies/participation';
import { companyLogo, createCompanyWithLogo, saveCompanyLogo } from '@/features/companies/logo';
import {
  recordSponsorshipPayment,
  sponsorshipReceipts,
  sponsorshipRevenue
} from '@/features/companies/sponsorship';
import { listPackages, editPackages } from '@/features/companies/packages';
import { listAssignments, assignPackage, changeAssignment } from '@/features/companies/assignments';
import { appHost, appOrigin } from '@/features/auth/config';
import { authEndpoint } from '@/features/auth/operations';
import { activeMembership, auditPage, workspaceEvents } from '@/features/workspace/data';
import {
  acceptInvitation,
  createInvitation,
  inviteCookieName,
  manageInvitation,
  newInvitationLink
} from '@/features/workspace/invitations';
import { createEventWithImages, readImage, saveImage } from '@/features/workspace/event-media';
import { changeMembership } from '@/features/workspace/members';
import { organizationId } from '@/features/workspace/model';
import { publicEvent } from '@/features/workspace/public-event';
import { saveEvent } from '@/features/workspace/events';
import { updateOrganization } from '@/features/workspace/settings';
import { withPrisma } from '@/server/db/prisma';
import type { PrismaClient } from '@prisma/expoos-client';

const url = process.env.TEST_DATABASE_URL;
const organization = { name: 'Test Expo', currency: 'USD', timezone: 'UTC' };
const mailbox: FixtureMail[] = [];
const password = 'a-long-test-password';

function database(name: string, run: (db: PrismaClient) => Promise<void>) {
  test(name, { timeout: 60_000 }, () =>
    withPrisma(url!, async (db) => {
      await db.$transaction(async (tx) => {
        const [target] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
        if (!target?.name.endsWith('_test')) {
          throw new Error(
            'These tests may only truncate a database whose actual name ends in _test.'
          );
        }
        await tx.$executeRaw`TRUNCATE "AuditEntry","InviteGrant","Invitation","EventGrant","Membership","Event","Organization","Verification","RateLimit","User" CASCADE`;
      });
      mailbox.length = 0;
      await run(db);
    })
  );
}

const address = (id: string) => id + '@example.test';
const ipRequest = (ip: string) => new Request('http://localhost', { headers: { 'x-real-ip': ip } });

function createUser(db: PrismaClient, id: string, emailVerified = true) {
  return db.user.create({ data: { id, name: id, email: address(id), emailVerified } });
}

async function createOwner(db: PrismaClient) {
  await createUser(db, 'owner');
  await db.organization.create({
    data: { id: organizationId, ...organization, email: { create: mailConfig() } }
  });
  await db.membership.create({ data: { organizationId, userId: 'owner', role: 'OWNER' } });
}

function mailConfig() {
  const { password: secret, ...fields } = testSmtp;
  return { ...fields, port: 587, passwordEncrypted: encryptSmtpPassword(secret) };
}

function emailed(to: string, pattern: RegExp) {
  const message = mailbox.findLast((item) => item.to === to && pattern.test(item.text));
  return message?.text.match(pattern)?.[1];
}

const invitationLink = (id: string) => emailed(address(id), /\/invite#([\w-]{43})/)!;

async function invite(by: string, id: string, role: 'ADMIN' | 'STAFF' = 'STAFF') {
  await createInvitation(by, { email: address(id), role, grants: [] });
  return invitationLink(id);
}

async function join(db: PrismaClient, by: string, id: string, role: 'ADMIN' | 'STAFF') {
  await createUser(db, id);
  await acceptInvitation(id, await invite(by, id, role));
  return (await db.membership.findFirstOrThrow({ where: { userId: id } })).id;
}

function authPost(path: string, body: object, cookie?: string) {
  const request = new Request(appOrigin + '/api/auth/' + path, {
    method: 'POST',
    headers: {
      origin: appOrigin,
      host: appHost,
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {})
    },
    body: JSON.stringify(body)
  });
  return authEndpoint({ params: {}, query: {}, body, request });
}

function signup(email: string, overrides = {}, origin = appOrigin) {
  return postAuth(
    new Request(appOrigin + '/api/auth/first-owner', {
      method: 'POST',
      headers: {
        host: appHost,
        origin,
        'content-type': 'application/json',
        'X-ExpoOS-Request': '1'
      },
      body: JSON.stringify({
        name: 'First owner',
        email,
        password,
        organizationName: organization.name,
        ...overrides
      })
    })
  );
}

function assertAllSucceeded(results: PromiseSettledResult<unknown>[]) {
  const failures = results.flatMap((result) =>
    result.status === 'rejected' ? [String(result.reason)] : []
  );
  assert.deepEqual(failures, []);
}

async function ticketEvent(db: PrismaClient, slug = 'ticket-fair') {
  return db.event.create({
    data: {
      name: 'Ticket Fair',
      slug,
      organizationId,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      status: 'PUBLISHED',
      everPublished: true,
      expectedAttendance: 999,
      startDate: new Date('2099-01-01'),
      endDate: new Date('2099-01-02')
    }
  });
}

async function addTicket(eventId: string, changes: Partial<TicketForm> = {}) {
  const base: TicketForm = {
    categoryId: null,
    allocationId: null,
    name: 'General Admission',
    description: 'Expo entry',
    colour: '#0b686e',
    pricing: 'FREE',
    price: '0',
    currency: 'INR',
    taxMode: 'NONE',
    taxLabel: '',
    taxRate: '0',
    inventory: 10,
    minPurchase: 1,
    maxPurchase: 10,
    maxPerAttendee: 1,
    salesStart: '',
    salesEnd: '',
    validFrom: '',
    validThrough: '',
    benefits: '',
    terms: '',
    cancellationPolicy: '',
    approvalRequired: false,
    transferEligible: false,
    waitlistEligible: false,
    visibility: 'PUBLIC',
    control: 'OPEN'
  };
  const result = await updateTickets('owner', eventId, 'save', {
    ...base,
    ...changes,
    timezone: 'Asia/Kolkata',
    requestId: randomUUID()
  });
  assert.ok('id' in result && typeof result.id === 'string');
  return result.id;
}

const newIssue = (ticketId: string, person: string) => ({
  ticketId,
  firstName: person,
  email: address(person),
  complimentary: false,
  requestId: randomUUID()
});

test('SMTP address classification allows public IPv4 and IPv6 only', () => {
  for (const address of ['8.8.4.4', '2606:4700::1111'])
    assert.equal(isPublicSmtpAddress(address), true);
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '168.63.129.16',
    '100.64.0.1',
    '224.0.0.1',
    '::1',
    '::ffff:8.8.4.4',
    '64:ff9b::a00:1',
    'fd00::1',
    'fe80::1',
    '3fff::1'
  ]) {
    assert.equal(isPublicSmtpAddress(address), false, address);
  }
});

(url ? describe : describe.skip)('workspace against PostgreSQL', () => {
  const saved = { ...process.env };
  let stopMail: () => Promise<void>;

  before(async () => {
    process.env.BETTER_AUTH_SECRET ||= 'test-secret-that-is-at-least-32-characters';
    stopMail = await startMailFixture(mailbox);
  });

  after(async () => {
    await stopMail?.();
    process.env = saved;
  });

  database('attendee identity, registration history and concurrent requests', async (db) => {
    await createOwner(db);
    const event = await saveEvent('owner', { name: 'One', startDate: null, endDate: null });
    const other = await saveEvent('owner', { name: 'Two', startDate: null, endDate: null });
    const person = {
      email: ' Lee+1@Example.test ',
      firstName: 'Lee',
      phone: '+14155552671',
      consent: true
    };
    const created = await saveAttendee('owner', person);
    assert.ok('id' in created);
    const { id } = created;
    const existing = await saveAttendee('owner', {
      ...person,
      email: 'lee+1@example.test',
      allowSimilar: true
    });
    assert.ok('exact' in existing && existing.exact && existing.duplicates[0].id === id);
    const maybe = await saveAttendee('owner', { ...person, email: 'lee@example.test' });
    assert.ok('exact' in maybe && !maybe.exact && maybe.duplicates.length === 1);
    await db.attendee.update({ where: { id }, data: { verifiedAt: new Date() } });
    const answers = [{ question: 'Diet', answer: 'Veg' }];
    const register = () =>
      changeRegistration('owner', event.id, 'register', { id, revision: 0, answers });
    const attempts = await Promise.allSettled([register(), register()]);
    assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
    await changeRegistration('owner', other.id, 'register', { id, revision: 0 });
    await saveAttendee('owner', {
      ...person,
      id,
      revision: 0,
      email: 'new@example.test',
      firstName: 'New'
    });
    await assert.rejects(saveAttendee('owner', { ...person, id, revision: 0 }));
    const row = await db.attendee.findUniqueOrThrow({ where: { id } });
    assert.equal(row.verifiedAt, null);
    assert.equal(row.consent, false);
    const first = await db.attendeeRegistration.findFirstOrThrow({ where: { eventId: event.id } });
    assert.equal((first.snapshot as { firstName: string }).firstName, 'Lee');
    assert.deepEqual(first.answers, answers);
    await changeRegistration('owner', event.id, 'cancel', { registrationId: first.id });
    await changeRegistration('owner', event.id, 'register', { id, revision: 1 });
    assert.equal(await db.attendeeRegistration.count({ where: { attendeeId: id } }), 3);
  });
  database(
    'ticket types share the event cap, including legacy registrations and internal passes',
    async (db) => {
      await createOwner(db);
      const event = await ticketEvent(db);
      const legacy = await saveAttendee('owner', {
        firstName: 'Legacy',
        email: address('legacy'),
        eventId: event.id
      });
      assert.ok('id' in legacy);
      await updateTickets('owner', event.id, 'capacity', { capacity: 1 });
      const extra = await saveAttendee('owner', {
        firstName: 'Extra',
        email: address('extra-roster')
      });
      assert.ok('id' in extra);
      await assert.rejects(
        changeRegistration('owner', event.id, 'register', { id: extra.id, revision: 0 }),
        { status: 409 }
      );
      assert.equal(
        await db.attendeeRegistration.count({ where: { eventId: event.id, cancelledAt: null } }),
        1
      );
      const internal = await addTicket(event.id, { name: 'Staff pass', visibility: 'INTERNAL' });
      const publicId = await addTicket(event.id);
      assert.equal((await catalogue(event.slug))!.items[0].status, 'SOLD_OUT');
      await assert.rejects(updateTickets('owner', event.id, 'issue', newIssue(publicId, 'extra')), {
        status: 409
      });
      const issue = await updateTickets('owner', event.id, 'issue', {
        ticketId: internal,
        attendeeId: legacy.id,
        complimentary: false,
        requestId: randomUUID()
      });
      assert.ok('code' in issue && issue.code);
      const registration = await db.attendeeRegistration.findFirstOrThrow({
        where: { attendeeId: legacy.id }
      });
      await changeRegistration('owner', event.id, 'cancel', { registrationId: registration.id });
      assert.equal(
        await db.ticketIssuance.count({ where: { ticketId: internal, state: 'VOIDED' } }),
        1
      );
      const attempts = await Promise.allSettled([
        updateTickets('owner', event.id, 'issue', newIssue(publicId, 'first')),
        updateTickets('owner', event.id, 'issue', newIssue(internal, 'second'))
      ]);
      assert.equal(attempts.filter((item) => item.status === 'fulfilled').length, 1);
      assert.equal((await ticketDashboard('owner', event.id)).event.registered, 1);
    }
  );

  database(
    'ticket approvals reserve no stock and enforce paid confirmation and the final type slot',
    async (db) => {
      await createOwner(db);
      const event = await ticketEvent(db);
      const id = await addTicket(event.id, {
        pricing: 'PAID',
        price: '499',
        inventory: 1,
        approvalRequired: true
      });
      await assert.rejects(updateTickets('owner', event.id, 'issue', newIssue(id, 'unconfirmed')), {
        status: 400
      });
      for (const person of ['one', 'two'])
        await updateTickets('owner', event.id, 'issue', {
          ...newIssue(id, person),
          complimentary: true
        });
      const dashboard = await ticketDashboard('owner', event.id);
      assert.equal(dashboard.event.registered, 0);
      assert.equal(dashboard.tickets[0].issued, 0);
      const requests = await ticketList('owner', event.id, { kind: 'requests' });
      const approvals = await Promise.allSettled(
        requests.items.map((row) =>
          updateTickets('owner', event.id, 'decide', {
            id: row.id,
            approve: true,
            complimentary: true
          })
        )
      );
      assert.equal(approvals.filter((item) => item.status === 'fulfilled').length, 1);
      const issued = await db.ticketIssuance.findFirstOrThrow({ where: { state: 'ISSUED' } });
      assert.equal(issued.complimentary, true);
      assert.equal((issued.snapshot as TicketForm).price, '499');
    }
  );

  database(
    'ticket retries, cancellation, visibility and pricing changes preserve request safety',
    async (db) => {
      await createOwner(db);
      const event = await ticketEvent(db);
      const type = await addTicket(event.id, { approvalRequired: true, visibility: 'INVITE_ONLY' });
      const person = await saveAttendee('owner', {
        firstName: 'Request',
        email: address('request')
      });
      assert.ok('id' in person);
      const invite = await updateTickets('owner', event.id, 'credential', {
        ticketId: type,
        attendeeId: person.id
      });
      assert.ok('secret' in invite);
      await updateTickets('owner', event.id, 'issue', {
        ticketId: type,
        attendeeId: person.id,
        complimentary: true,
        requestId: randomUUID(),
        token: invite.secret
      });
      await changeRegistration('owner', event.id, 'register', { id: person.id, revision: 0 });
      const registration = await db.attendeeRegistration.findFirstOrThrow({
        where: { attendeeId: person.id }
      });
      await changeRegistration('owner', event.id, 'cancel', { registrationId: registration.id });
      assert.equal((await db.ticketIssuance.findFirstOrThrow()).state, 'STALE');
      await updateTickets('owner', event.id, 'issue', {
        ticketId: type,
        attendeeId: person.id,
        complimentary: true,
        requestId: randomUUID(),
        token: invite.secret
      });
      const current = (await ticketDashboard('owner', event.id)).tickets.find(
        (t) => t.id === type
      )!;
      await updateTickets('owner', event.id, 'save', {
        ...current,
        id: type,
        revision: current.revision,
        visibility: 'PUBLIC'
      });
      assert.equal(await db.ticketIssuance.count({ where: { state: 'PENDING' } }), 0);
      await updateTickets('owner', event.id, 'issue', {
        ticketId: type,
        attendeeId: person.id,
        complimentary: true,
        requestId: randomUUID()
      });
      const pending = await db.ticketIssuance.findFirstOrThrow({ where: { state: 'PENDING' } });
      const changed = (await ticketDashboard('owner', event.id)).tickets.find(
        (t) => t.id === type
      )!;
      await updateTickets('owner', event.id, 'save', {
        ...changed,
        id: type,
        revision: changed.revision,
        pricing: 'PAID',
        price: '100'
      });
      await assert.rejects(
        updateTickets('owner', event.id, 'decide', { id: pending.id, approve: true }),
        { status: 400 }
      );
      await updateTickets('owner', event.id, 'decide', {
        id: pending.id,
        approve: true,
        complimentary: true
      });
      const base = (await ticketDashboard('owner', event.id)).tickets.find((t) => t.id === type)!;
      const requestId = randomUUID();
      const payload = {
        ...base,
        id: undefined,
        revision: undefined,
        requestId,
        name: 'Retry',
        price: '100.00'
      };
      const first = await updateTickets('owner', event.id, 'save', payload);
      const retry = await updateTickets('owner', event.id, 'save', { ...payload, price: '100' });
      assert.deepEqual(first, retry);
      await assert.rejects(
        updateTickets('owner', event.id, 'save', { ...payload, inventory: 99 }),
        { status: 409 }
      );
      await assert.rejects(
        updateTickets('owner', event.id, 'save', {
          ...payload,
          requestId: randomUUID(),
          salesStart: '2098-01-01T09:00',
          timezone: 'UTC'
        }),
        { status: 409 }
      );
      const privateType = await addTicket(event.id, { visibility: 'HIDDEN' });
      await assert.rejects(
        updateTickets('owner', event.id, 'credential', {
          ticketId: privateType,
          expiresAt: '2098-01-01T09:00',
          timezone: 'UTC'
        }),
        { status: 409, message: 'The event timezone changed. Refresh the form before saving.' }
      );
      const credential = await updateTickets('owner', event.id, 'credential', {
        ticketId: privateType,
        expiresAt: '2098-01-01T09:00',
        timezone: 'Asia/Kolkata'
      });
      assert.ok('secret' in credential);
      const scheduled = {
        ...payload,
        requestId: randomUUID(),
        salesStart: '2098-01-01T09:00',
        timezone: 'Asia/Kolkata'
      };
      const savedScheduled = await updateTickets('owner', event.id, 'save', scheduled);
      const taxable = {
        ...payload,
        requestId: randomUUID(),
        taxMode: 'EXCLUSIVE',
        taxLabel: 'Tax',
        taxRate: '0'
      };
      const savedTaxable = await updateTickets('owner', event.id, 'save', taxable);
      assert.deepEqual(
        await updateTickets('owner', event.id, 'save', { ...taxable, taxRate: '0.00' }),
        savedTaxable
      );
      await assert.rejects(updateTickets('owner', event.id, 'save', { ...taxable, taxRate: '' }), {
        status: 409
      });
      await db.event.update({ where: { id: event.id }, data: { timezone: 'UTC' } });
      assert.deepEqual(await updateTickets('owner', event.id, 'save', scheduled), savedScheduled);
      await assert.rejects(
        updateTickets('owner', event.id, 'save', { ...scheduled, requestId: randomUUID() }),
        { status: 409, message: 'The event timezone changed. Refresh the form before saving.' }
      );
    }
  );

  database('pending approvals precede newer history at page boundaries', async (db) => {
    await createOwner(db);
    const event = await ticketEvent(db);
    const type = await addTicket(event.id, { approvalRequired: true });
    await updateTickets('owner', event.id, 'issue', newIssue(type, 'old-pending'));
    for (const person of ['history-one', 'history-two']) {
      await updateTickets('owner', event.id, 'issue', newIssue(type, person));
      const row = await db.ticketIssuance.findFirstOrThrow({
        where: { attendee: { email: address(person) } }
      });
      await updateTickets('owner', event.id, 'decide', {
        id: row.id,
        approve: false,
        reason: 'No'
      });
    }
    const page = await ticketList('owner', event.id, { kind: 'requests' }, 1);
    assert.equal(page.items[0].status, 'pending');
    assert.equal(page.total, 3);
    const stale = await db.ticketIssuance.findFirstOrThrow({
      where: { attendee: { email: address('history-two') } }
    });
    const declined = await db.ticketIssuance.findFirstOrThrow({
      where: { attendee: { email: address('history-one') } }
    });
    await db.ticketIssuance.update({
      where: { id: stale.id },
      data: { state: 'STALE', createdAt: new Date('2027-01-02T00:00:00Z') }
    });
    await db.ticketIssuance.update({
      where: { id: declined.id },
      data: { createdAt: new Date('2027-01-01T00:00:00Z') }
    });
    const boundary = await ticketList('owner', event.id, { kind: 'requests', page: 1 }, 2);
    const next = await ticketList('owner', event.id, { kind: 'requests', page: 2 }, 2);
    assert.deepEqual(
      boundary.items.map((row) => row.status),
      ['pending', 'stale']
    );
    assert.deepEqual(
      next.items.map((row) => row.status),
      ['declined']
    );
  });

  database(
    'public catalogue, private credentials and organizer roles stay event scoped',
    async (db) => {
      await createOwner(db);
      const event = await ticketEvent(db);
      const other = await ticketEvent(db, 'different-ticket-fair');
      const hidden = await addTicket(event.id, { name: 'Hidden', visibility: 'HIDDEN' });
      const gated = await addTicket(event.id, { name: 'Code pass', visibility: 'ACCESS_CODE' });
      const visible = await addTicket(event.id);
      await addTicket(event.id, { name: 'Draft', control: 'DRAFT' });
      assert.deepEqual(
        (await catalogue(event.slug))!.items.map((item) => item.id),
        [visible]
      );
      const link = await updateTickets('owner', event.id, 'credential', { ticketId: hidden });
      const code = await updateTickets('owner', event.id, 'credential', { ticketId: gated });
      assert.ok('secret' in link && 'secret' in code);
      const list = await unlockTicket(event.slug, { token: link.secret }, undefined);
      assert.equal(list.headers.get('Cache-Control'), 'no-store');
      assert.equal((await list.json()).items[0].name, 'Hidden');
      assert.equal((await unlockTicket(other.slug, { token: link.secret }, undefined)).status, 404);
      assert.equal((await unlockTicket(event.slug, { token: code.secret }, undefined)).status, 404);
      assert.equal((await unlockTicket(event.slug, { code: code.secret }, undefined)).status, 200);
      const stored = await db.ticketCredential.findFirstOrThrow({ where: { ticketId: gated } });
      await updateTickets('owner', event.id, 'revoke', { id: stored.id });
      assert.equal((await unlockTicket(event.slug, { code: code.secret }, undefined)).status, 404);
      await db.event.update({ where: { id: event.id }, data: { status: 'DRAFT' } });
      assert.equal(await catalogue(event.slug), null);
      assert.equal((await unlockTicket(event.slug, { token: link.secret }, undefined)).status, 404);
      const memberId = await join(db, 'owner', 'ticket-staff', 'STAFF');
      await changeMembership('owner', memberId, 0, {
        role: 'STAFF',
        grants: [{ eventId: event.id, permission: 'ATTENDEES' }]
      });
      assert.equal((await ticketDashboard('ticket-staff', event.id)).canIssue, true);
      await assert.rejects(ticketDashboard('ticket-staff', other.id), { status: 404 });
      await assert.rejects(updateTickets('ticket-staff', event.id, 'capacity', { capacity: 10 }), {
        status: 403
      });
    }
  );

  database('ticket permissions, pagination and saved issuance names', async (db) => {
    await createOwner(db);
    const event = await ticketEvent(db);
    const manager = await join(db, 'owner', 'ticket-manager', 'STAFF');
    await db.event.update({ where: { id: event.id }, data: { managerId: manager } });
    const type = await addTicket(event.id);
    await updateTickets('owner', event.id, 'issue', {
      ...newIssue(type, 'jane'),
      firstName: 'Jane',
      lastName: 'Doe'
    });
    const issued = await db.ticketIssuance.findFirstOrThrow({
      where: { eventId: event.id, state: 'ISSUED' }
    });
    const managerView = await ticketDashboard('ticket-manager', event.id);
    assert.equal(managerView.canConfigure, true);
    const invited = await saveAttendee('owner', {
      firstName: 'Private',
      email: address('private')
    });
    assert.ok('id' in invited);
    const privateType = await addTicket(event.id, { visibility: 'INVITE_ONLY' });
    await updateTickets('owner', event.id, 'credential', {
      ticketId: privateType,
      attendeeId: invited.id
    });
    const privateCredential = await db.ticketCredential.findFirstOrThrow({
      where: { ticketId: privateType }
    });
    const restrictedView = await ticketDashboard('ticket-manager', event.id);
    assert.deepEqual(
      restrictedView.tickets.find((ticket) => ticket.id === privateType)?.credentials,
      []
    );
    await assert.rejects(
      updateTickets('ticket-manager', event.id, 'credential', {
        ticketId: privateType,
        attendeeId: invited.id
      }),
      { status: 403 }
    );
    await assert.rejects(
      updateTickets('ticket-manager', event.id, 'revoke', { id: privateCredential.id }),
      { status: 403 }
    );
    assert.equal(managerView.canIssue, false);
    await assert.rejects(ticketList('ticket-manager', event.id, { kind: 'issuances' }), {
      status: 403
    });
    await assert.rejects(ticketPeople('ticket-manager', event.id, { q: 'Jane' }), { status: 403 });
    await assert.rejects(updateTickets('ticket-manager', event.id, 'void', { id: issued.id }), {
      status: 403
    });
    await assert.rejects(
      updateTickets('ticket-manager', event.id, 'decide', { id: issued.id, approve: true }),
      { status: 403 }
    );
    assert.equal((await ticketPeople('owner', event.id, { q: 'Jane Doe' })).items.length, 1);
    await db.ticketType.update({ where: { id: type }, data: { name: 'Renamed' } });
    const page = await ticketList('owner', event.id, { kind: 'issuances', page: '1' });
    assert.equal(page.total, 1);
    assert.equal(page.items[0].ticketName, 'General Admission');
  });

  database(
    'invitation expiry, rotation, revocation and merge reconcile pending requests',
    async (db) => {
      await createOwner(db);
      const event = await ticketEvent(db);
      const keep = await saveAttendee('owner', { firstName: 'Keep', email: address('keep') });
      const drop = await saveAttendee('owner', { firstName: 'Drop', email: address('drop') });
      assert.ok('id' in keep && 'id' in drop);
      const inviteType = await addTicket(event.id, {
        visibility: 'INVITE_ONLY',
        approvalRequired: true
      });
      const issuedType = await addTicket(event.id);
      const original = await updateTickets('owner', event.id, 'credential', {
        ticketId: inviteType,
        attendeeId: drop.id,
        expiresAt: '2098-03-01T18:00',
        timezone: 'Asia/Kolkata'
      });
      assert.ok('secret' in original);
      const secret = String(original.secret);
      const credential = await db.ticketCredential.findFirstOrThrow({
        where: { ticketId: inviteType }
      });
      assert.equal(credential.expiresAt?.toISOString(), '2098-03-01T12:30:00.000Z');
      await db.$transaction(async (tx) => {
        assert.ok(await verifyCredential(tx, event.id, secret, new Date('2098-03-01T12:29:59Z')));
        assert.equal(
          await verifyCredential(tx, event.id, secret, new Date('2098-03-01T12:30:00Z')),
          null
        );
      });
      await updateTickets('owner', event.id, 'issue', {
        ticketId: inviteType,
        attendeeId: drop.id,
        token: secret,
        complimentary: false,
        requestId: randomUUID()
      });
      const rotated = await updateTickets('owner', event.id, 'credential', {
        ticketId: inviteType,
        rotateId: credential.id
      });
      assert.ok('secret' in rotated);
      assert.equal(
        (await db.ticketIssuance.findFirstOrThrow({ where: { credentialId: credential.id } }))
          .state,
        'STALE'
      );
      const next = await db.ticketCredential.findFirstOrThrow({
        where: { ticketId: inviteType, revokedAt: null }
      });
      assert.equal(next.expiresAt?.toISOString(), credential.expiresAt?.toISOString());
      await updateTickets('owner', event.id, 'issue', {
        ticketId: inviteType,
        attendeeId: drop.id,
        token: rotated.secret,
        complimentary: false,
        requestId: randomUUID()
      });
      await updateTickets('owner', event.id, 'issue', {
        ticketId: issuedType,
        attendeeId: keep.id,
        complimentary: false,
        requestId: randomUUID()
      });
      await mergeAttendees('owner', {
        keepId: keep.id,
        dropId: drop.id,
        keepRevision: 0,
        dropRevision: 0,
        fromRight: []
      });
      assert.equal(
        (await db.ticketIssuance.findFirstOrThrow({ where: { credentialId: next.id } })).state,
        'STALE'
      );
      assert.equal(
        await db.ticketIssuance.count({ where: { attendeeId: keep.id, state: 'ISSUED' } }),
        1
      );
      assert.equal(
        (await unlockTicket(event.slug, { token: rotated.secret }, undefined)).status,
        404
      );
      const other = await saveAttendee('owner', { firstName: 'Other', email: address('other') });
      assert.ok('id' in other);
      const invitation = await updateTickets('owner', event.id, 'credential', {
        ticketId: inviteType,
        attendeeId: other.id
      });
      assert.ok('secret' in invitation);
      const last = await db.ticketCredential.findFirstOrThrow({
        where: { ticketId: inviteType, attendeeId: other.id, revokedAt: null }
      });
      await updateTickets('owner', event.id, 'issue', {
        ticketId: inviteType,
        attendeeId: other.id,
        token: invitation.secret,
        complimentary: false,
        requestId: randomUUID()
      });
      await updateTickets('owner', event.id, 'revoke', { id: last.id });
      assert.equal(
        (await db.ticketIssuance.findFirstOrThrow({ where: { credentialId: last.id } })).state,
        'STALE'
      );
      assert.equal(
        await db.ticketIssuance.count({ where: { attendeeId: keep.id, state: 'ISSUED' } }),
        1
      );
    }
  );

  database('public unlock charges the shared limit only for failed verifications', async (db) => {
    await createOwner(db);
    const event = await ticketEvent(db);
    const type = await addTicket(event.id, { visibility: 'HIDDEN' });
    const link = await updateTickets('owner', event.id, 'credential', { ticketId: type });
    assert.ok('secret' in link);
    const limits = { general: 8, clientFailures: 2, eventFailures: 10 };
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await unlockTicket(event.slug, { token: link.secret }, ipRequest('10.3.3.3'), limits))
          .status,
        200
      );
    for (let i = 0; i < 2; i++)
      assert.equal(
        (await unlockTicket(event.slug, { token: 'wrong' }, ipRequest('10.3.3.3'), limits)).status,
        404
      );
    assert.equal(
      (await unlockTicket(event.slug, { token: 'wrong' }, ipRequest('10.3.3.3'), limits)).status,
      429
    );
    assert.equal(
      (await unlockTicket(event.slug, { token: link.secret }, ipRequest('10.3.3.3'), limits))
        .status,
      200
    );
    assert.equal(
      (await unlockTicket(event.slug, { token: link.secret }, ipRequest('10.3.3.3'), limits))
        .status,
      200
    );
    assert.equal(
      (await unlockTicket(event.slug, { token: link.secret }, ipRequest('10.3.3.3'), limits))
        .status,
      429
    );
    await db.rateLimit.deleteMany();
    for (let i = 0; i < 240; i++) {
      assert.equal(
        (
          await unlockTicket(
            event.slug,
            { token: link.secret },
            ipRequest(`10.0.${Math.floor(i / 250)}.${(i % 250) + 1}`)
          )
        ).status,
        200
      );
    }
    assert.equal(await db.rateLimit.count({ where: { key: `tickets/unlock/${event.id}` } }), 0);
    for (let i = 0; i < 20; i++)
      await unlockTicket(event.slug, { token: 'wrong' }, ipRequest('10.1.1.1'));
    assert.equal(
      (await unlockTicket(event.slug, { token: 'wrong' }, ipRequest('10.1.1.1'))).status,
      429
    );
    const shared = await db.rateLimit.findUniqueOrThrow({
      where: { key: `tickets/unlock/${event.id}` }
    });
    assert.equal(shared.count, 20);
    assert.equal(
      (await unlockTicket(event.slug, { token: link.secret }, ipRequest('10.2.2.2'))).status,
      200
    );
  });

  database('the attendee source filter matches one source, not part of another', async (db) => {
    await createOwner(db);
    await saveAttendee('owner', { firstName: 'A', email: address('a'), source: 'Web' });
    await saveAttendee('owner', { firstName: 'B', email: address('b'), source: 'website' });
    const found = await readDirectory('owner', 'list', { source: 'web' });
    assert.ok('total' in found && found.total === 1);
  });
  database(
    'attendee grants are event scoped and check-in cannot search private fields',
    async (db) => {
      await createOwner(db);
      const { id } = await saveEvent('owner', { name: 'One', startDate: null, endDate: null });
      const other = await saveEvent('owner', { name: 'Two', startDate: null, endDate: null });
      for (const permission of ['ATTENDEES', 'CHECK_IN', 'SALES'] as const) {
        const membershipId = await join(db, 'owner', permission.toLowerCase(), 'STAFF');
        await db.eventGrant.create({ data: { eventId: id, membershipId, permission } });
      }
      const info = { email: 'private@example.test', firstName: 'Jo' };
      const reg = await changeRegistration('attendees', id, 'register', info);
      const list = await roster('check_in', id, {});
      assert.deepEqual(list.items, [
        { id: reg.id, firstName: 'Jo', lastName: '', cancelledAt: null }
      ]);
      assert.equal((await roster('check_in', id, { q: 'private' })).total, 0);
      await assert.rejects(
        changeRegistration('check_in', id, 'cancel', { registrationId: reg.id })
      );
      await assert.rejects(roster('sales', id, {}));
      await assert.rejects(roster('attendees', other.id, {}));
      await assert.rejects(readDirectory('attendees', 'list', {}));
      await assert.rejects(exportDirectory('attendees', {}));
      await changeRegistration('attendees', id, 'cancel', { registrationId: reg.id });
    }
  );
  database('roster contacts use event snapshots and search literal patterns', async (db) => {
    await createOwner(db);
    const event = await saveEvent('owner', { name: 'Snapshot', startDate: null, endDate: null });
    const membershipId = await join(db, 'owner', 'eventstaff', 'STAFF');
    await db.eventGrant.create({
      data: { eventId: event.id, membershipId, permission: 'ATTENDEES' }
    });
    const saved = await saveAttendee('owner', {
      firstName: 'Jo',
      email: 'old@example.test',
      phone: '+14155552671',
      eventId: event.id
    });
    assert.ok('id' in saved);
    await saveAttendee('owner', {
      id: saved.id,
      revision: 0,
      firstName: 'Jo',
      email: 'new@example.test',
      phone: '+14155552672'
    });
    const item = (await roster('eventstaff', event.id, {})).items[0];
    assert.ok('email' in item);
    assert.equal(item.email, 'old@example.test');
    assert.ok(item.snapshot && !('phone' in item.snapshot));
    assert.equal((await roster('eventstaff', event.id, { q: 'old@' })).total, 1);
    assert.equal((await roster('eventstaff', event.id, { q: 'new@' })).total, 0);
    assert.equal((await roster('eventstaff', event.id, { q: '55552671' })).total, 0);
    assert.equal((await roster('eventstaff', event.id, { q: '%' })).total, 0);
    assert.equal((await roster('owner', event.id, { q: 'new@' })).total, 1);
  });
  database('directory source filters and export apply literal matches on all pages', async (db) => {
    await createOwner(db);
    for (let i = 0; i < 26; i++) {
      await saveAttendee('owner', {
        firstName: 'Match' + i,
        email: `match${i}@example.test`,
        source: 'Referral'
      });
    }
    await saveAttendee('owner', {
      firstName: 'Other',
      email: 'other@example.test',
      source: 'Referral partner'
    });
    const event = await saveEvent('owner', { name: 'Source', startDate: null, endDate: null });
    const attendee = await db.attendee.findFirstOrThrow({ where: { email: 'other@example.test' } });
    await changeRegistration('owner', event.id, 'register', {
      id: attendee.id,
      revision: attendee.revision,
      source: 'Referral partner'
    });
    const eventMatches = await readDirectory('owner', 'list', {
      eventId: event.id,
      source: 'referral'
    });
    assert.ok('total' in eventMatches);
    assert.equal(eventMatches.total, 0);
    const list = await readDirectory('owner', 'list', { source: 'rEfErRaL' });
    assert.ok('total' in list);
    assert.equal(list.total, 26);
    const wildcard = await readDirectory('owner', 'list', { q: '%' });
    assert.ok('total' in wildcard);
    assert.equal(wildcard.total, 0);
    const csv = await exportDirectory('owner', { source: 'referral', page: 2 });
    const output = Buffer.from(csv.data).toString();
    assert.equal(output.split('\r\n').length, 27);
    assert.ok(output.includes('match0@example.test') && output.includes('match25@example.test'));
    assert.ok(!output.includes('other@example.test'));
  });
  database(
    'merge retains history, respects verified identity and blocks overlapping events',
    async (db) => {
      await createOwner(db);
      const { id } = await saveEvent('owner', { name: 'One', startDate: null, endDate: null });
      const a = await saveAttendee('owner', {
        firstName: 'A',
        email: address('a'),
        eventId: id,
        consent: true
      });
      const b = await saveAttendee('owner', { firstName: 'B', email: address('b'), eventId: id });
      assert.ok('id' in a && 'id' in b);
      await addNote('owner', { id: b.id, text: 'Call' });
      const merge = () =>
        mergeAttendees('owner', {
          keepId: a.id,
          dropId: b.id,
          keepRevision: 0,
          dropRevision: 0,
          fromRight: ['firstName']
        });
      await assert.rejects(merge(), /active registration/);
      const reg = await db.attendeeRegistration.findFirstOrThrow({ where: { attendeeId: b.id } });
      await changeRegistration('owner', id, 'cancel', { registrationId: reg.id });
      await db.attendee.updateMany({ data: { verifiedAt: new Date() } });
      await assert.rejects(merge(), /verified email/);
      await db.attendee.update({ where: { id: b.id }, data: { verifiedAt: null } });
      await merge();
      const profile = await readDirectory('owner', 'profile', { id: b.id });
      assert.ok('person' in profile && profile.person);
      assert.equal(profile.person.id, a.id);
      assert.equal(profile.person.firstName, 'B');
      assert.equal(profile.person.consent, false);
      assert.equal(profile.notes[0].text, 'Call');
      assert.equal(profile.registrations.length, 2);
    }
  );
  database(
    'spreadsheet preview rechecks duplicates, filters export and round trips XLSX',
    async (db) => {
      await createOwner(db);
      const form = new FormData();
      form.set(
        'file',
        new File(
          [
            'firstName,email,phone\n=Lee,a@example.test,+14155552671\nLee,A@example.test,\nNo,bad,\nSam,b@example.test,'
          ],
          'people.csv'
        )
      );
      const preview = await importDirectory('owner', form, false);
      assert.ok('ready' in preview && preview.ready === 2);
      form.set('token', preview.token);
      await saveAttendee('owner', { firstName: 'Sam', email: address('b') });
      await assert.rejects(importDirectory('owner', form, true), /changed/);
      const next = await importDirectory('owner', form, false);
      assert.ok('ready' in next && next.ready === 1);
      form.set('token', next.token);
      assert.deepEqual(await importDirectory('owner', form, true), { count: 1 });
      const csv = await exportDirectory('owner', { q: 'Lee' });
      const text = Buffer.from(csv.data).toString();
      assert.ok(text.includes("'=Lee") && !text.includes('Sam'));
      const book = await exportDirectory('owner', { format: 'xlsx' });
      form.set('file', new File([new Uint8Array(book.data)], 'people.xlsx'));
      const check = await importDirectory('owner', form, false);
      assert.ok(
        'ready' in check &&
          check.ready === 0 &&
          check.rows.every((r) => r.issue === 'Duplicate email')
      );
    }
  );
  database(
    'owners can preview, save and restore templates with revision protection',
    async (db) => {
      const first = await signup(address('template-owner'));
      const cookie = first.headers.getSetCookie()[0]!.split(';')[0];
      const headers = new Headers({ cookie, host: appHost, origin: appOrigin });
      const owner = await db.user.findUniqueOrThrow({
        where: { email: address('template-owner') }
      });
      const draft = {
        kind: 'invitation',
        subject: 'Welcome to {{organizationname}}',
        html: '<div data-email-action="true">Join now</div><p>Hi {{firstname}}!</p>'
      };

      const views = await emailTemplateViews(owner.id);
      assert.deepEqual(
        views.map((view) => view.kind),
        [...templateKinds]
      );
      assert.ok(views.every((view) => !view.custom && view.revision === 0));
      await createUser(db, 'other-admin');
      await db.membership.create({
        data: { organizationId, userId: 'other-admin', role: 'ADMIN' }
      });
      const source = { kind: draft.kind, html: '<p>Draft without its button</p>' };
      await assert.rejects(prepareVisualTemplate('other-admin', source), { status: 403 });
      await assert.rejects(previewEmailTemplate('other-admin', draft), { status: 403 });
      assert.deepEqual(await prepareVisualTemplate(owner.id, source), { html: source.html });
      await assert.rejects(
        updateEmailTemplate('other-admin', headers, {
          ...draft,
          currentPassword: password,
          revision: 0
        }),
        { status: 403 }
      );

      const preview = await previewEmailTemplate(owner.id, draft);
      assert.equal(preview.subject, 'Welcome to Example Events');
      assert.ok(!preview.html.includes('href='));
      assert.ok(preview.text.includes('Hi Jamie!'));
      assert.equal(await db.emailTemplate.count(), 0);

      await assert.rejects(
        updateEmailTemplate(owner.id, headers, { ...draft, currentPassword: 'wrong', revision: 0 }),
        { status: 403 }
      );
      const saved = await updateEmailTemplate(owner.id, headers, {
        ...draft,
        currentPassword: password,
        revision: 0
      });
      assert.equal(saved.revision, 1);
      assert.equal(saved.custom, true);
      await assert.rejects(
        updateEmailTemplate(owner.id, headers, {
          ...draft,
          currentPassword: password,
          revision: 0
        }),
        { status: 409 }
      );
      const restored = await updateEmailTemplate(
        owner.id,
        headers,
        { kind: draft.kind, currentPassword: password, revision: 1 },
        true
      );
      assert.equal(restored.revision, 2);
      assert.equal(restored.custom, false);
      assert.equal(restored.html, emailTemplates.invitation.html);
      assert.deepEqual(
        (
          await db.auditEntry.findMany({
            where: { action: { startsWith: 'email.template_' } },
            orderBy: { createdAt: 'asc' }
          })
        ).map(({ action }) => action),
        ['email.template_saved', 'email.template_restored']
      );
    }
  );

  database(
    'all SMTP messages use their active template and preserve original action URLs',
    async (db) => {
      const first = await signup(address('mail-owner'));
      const cookie = first.headers.getSetCookie()[0]!.split(';')[0];
      const headers = new Headers({ cookie, host: appHost, origin: appOrigin });
      const owner = await db.user.findUniqueOrThrow({ where: { email: address('mail-owner') } });
      await saveSmtp(owner.id, headers, {
        ...testSmtp,
        revision: 0,
        currentPassword: password,
        port: '587',
        fromName: ''
      });
      for (const kind of templateKinds) {
        const marker =
          kind === 'smtp-test' ? '' : '<div data-email-action="true">Continue with ExpoOS</div>';
        await updateEmailTemplate(owner.id, headers, {
          kind,
          currentPassword: password,
          revision: 0,
          subject: kind + ' • {{firstname}}',
          html: marker + '<p>Hi {{firstname}}, this message is for {{recipientemail}}.</p>'
        });
      }
      await sendSmtpTest(owner.id, { revision: 1 });
      const email = address('template-invitee');
      const token = await invite(owner.id, 'template-invitee');
      const invitation = mailbox.find(({ subject }) => subject === 'invitation • there');
      assert.ok(invitation);
      assert.ok(invitation.html.includes(appOrigin + '/invite#' + token));
      assert.ok(
        invitation.html.indexOf('Continue with ExpoOS') < invitation.html.indexOf('Hi there')
      );

      await authPost(
        'sign-up/email',
        { email, name: 'Jamie Chen', password },
        inviteCookieName + '=' + token
      );
      const verification = mailbox.find(({ subject }) => subject === 'verification • Jamie');
      assert.ok(verification?.text.includes('Hi Jamie'));
      const verifyUrl = verification?.text
        .split(/\s+/)
        .find((part) => part.startsWith(appOrigin + '/api/auth/verify-email?'));
      assert.ok(verifyUrl);
      await authEndpoint({
        params: {},
        query: {},
        body: undefined,
        request: new Request(verifyUrl, { headers: { host: appHost } })
      });
      const user = await db.user.findUniqueOrThrow({ where: { email } });
      assert.equal(user.emailVerified, true);
      await acceptInvitation(user.id, token);

      await authPost('request-password-reset', { email });
      const reset = mailbox.find(({ subject }) => subject === 'password-reset • Jamie');
      assert.ok(reset?.html.includes('Continue with ExpoOS'));
      const resetToken = emailed(email, /reset=([\w-]+)/);
      assert.ok(resetToken);
      assert.equal(
        (await authPost('reset-password', { token: resetToken, newPassword: password })).status,
        200
      );
      assert.ok(
        mailbox.some(({ to, subject }) => to === owner.email && subject === 'smtp-test • First')
      );
    }
  );

  database('one concurrent first-owner signup creates an account and signs it in', async (db) => {
    assert.equal((await signup(address('outside'), {}, 'https://other.example')).status, 403);
    assert.equal((await signup(address('invalid'), { password: 'short' })).status, 400);
    assert.equal(await db.organization.count(), 0);

    const results = await Promise.all([signup(address('first')), signup(address('second'))]);
    assert.deepEqual(results.map((response) => response.status).toSorted(), [201, 409]);
    const created = results.find((response) => response.ok)!;
    const cookie = created.headers.getSetCookie()[0]?.split(';')[0];
    assert.ok(cookie);
    assert.deepEqual(await created.json(), { created: true });
    assert.equal(results.find((response) => !response.ok)?.headers.has('set-cookie'), false);

    const user = await db.user.findFirstOrThrow();
    assert.equal(user.emailVerified, false);
    assert.equal((await activeMembership(db, user.id))?.role, 'OWNER');
    assert.deepEqual(await db.organization.findFirstOrThrow(), {
      id: organizationId,
      ...organization
    });
    assert.equal(await db.user.count(), 1);
    assert.equal(await db.account.count(), 1);
    assert.equal(await db.session.count(), 1);
    assert.equal(await db.invitation.count(), 0);
    assert.equal(mailbox.length, 0);

    const session = await authEndpoint({
      params: {},
      query: {},
      body: undefined,
      request: new Request(appOrigin + '/api/auth/get-session', {
        headers: { host: appHost, cookie }
      })
    });
    assert.equal((await session.json()).user.id, user.id);
    assert.equal((await signup(address('late'))).status, 409);
    await assert.rejects(
      authPost('sign-up/email', { email: address('late'), name: 'Late visitor', password }),
      { status: 403 }
    );

    assert.equal((await authPost('sign-in/email', { email: user.email, password })).status, 200);
    assert.equal(mailbox.length, 0);
    await authPost('request-password-reset', { email: user.email });
    assert.equal(mailbox.length, 0);
    await db.emailSettings.create({ data: { organizationId, ...mailConfig() } });
    await authPost('request-password-reset', { email: user.email });
    assert.ok(emailed(user.email, /reset=([\w-]+)/));
  });

  database(
    'owners configure SMTP over TLS and failed changes keep the previous settings',
    async (db) => {
      const signedUp = await signup(address('settings-owner'));
      assert.equal(signedUp.status, 201);
      const cookie = signedUp.headers.getSetCookie()[0]!.split(';')[0];
      const headers = new Headers({ cookie, host: appHost, origin: appOrigin });
      const owner = await db.user.findUniqueOrThrow({
        where: { email: address('settings-owner') }
      });
      const input = { ...testSmtp, currentPassword: password, port: '465', fromName: 'ExpoOS' };

      assert.equal((await emailSettingsView()).configured, false);
      await assert.rejects(
        saveSmtp(owner.id, headers, { ...input, revision: 0, currentPassword: 'incorrect' }),
        { status: 403 }
      );
      assert.equal(await db.emailSettings.count(), 0);
      await saveSmtp(owner.id, headers, { ...input, revision: 0 });
      const saved = await db.emailSettings.findUniqueOrThrow({ where: { organizationId } });
      assert.equal(saved.revision, 1);
      assert.notEqual(saved.passwordEncrypted, testSmtp.password);
      assert.equal('passwordEncrypted' in (await emailSettingsView()), false);
      assert.equal(JSON.stringify(await emailSettingsView()).includes(testSmtp.password), false);

      await assert.rejects(saveSmtp(owner.id, headers, { ...input, revision: 0 }), { status: 409 });
      await assert.rejects(
        saveSmtp(owner.id, headers, { ...input, revision: 1, password: 'incorrect' }),
        { status: 400, message: 'The SMTP server rejected the username or password.' }
      );
      assert.deepEqual(await db.emailSettings.findUnique({ where: { organizationId } }), saved);
      await sendSmtpTest(owner.id, { revision: 1 });
      assert.deepEqual(
        mailbox.map(({ to }) => to),
        [owner.email]
      );
      await disconnectSmtp(owner.id, headers, { revision: 1, currentPassword: password });
      assert.equal((await emailSettingsView()).configured, false);
      assert.equal((await emailSettingsView()).verificationRequired, true);
      assert.equal(
        JSON.stringify(await db.auditEntry.findMany()).includes(testSmtp.password),
        false
      );
    }
  );

  database(
    'SMTP rejects non-owner operations, other origins, unsafe addresses and invalid TLS',
    async (db) => {
      const first = await signup(address('settings-owner'));
      const cookie = first.headers.getSetCookie()[0]!.split(';')[0];
      const owner = await db.user.findUniqueOrThrow({
        where: { email: address('settings-owner') }
      });
      await createUser(db, 'other-admin');
      await db.membership.create({
        data: { organizationId, userId: 'other-admin', role: 'ADMIN' }
      });
      await assert.rejects(sendSmtpTest('other-admin', { revision: 0 }), { status: 403 });
      const request = new Request(appOrigin + '/api/workspace/email-test', {
        method: 'POST',
        headers: {
          origin: 'https://other.example',
          host: appHost,
          cookie,
          'sec-fetch-site': 'cross-site'
        }
      });
      assert.equal(
        (await postWorkspace(request, { params: Promise.resolve({ operation: 'email-test' }) }))
          .status,
        403
      );
      const args = { ...testSmtp, port: 587, fromName: null } as const;
      for (const hostname of ['blocked.example.test', '127.0.0.1'])
        await assert.rejects(runSmtp({ ...args, hostname }), { reason: 'hostname' });
      // The owner must be told the certificate is the problem, with either kind of TLS.
      for (const port of [465, 587] as const)
        for (const hostname of ['untrusted.example.test', 'wrong-name.example.test'])
          await assert.rejects(runSmtp({ ...args, port, hostname }), { reason: 'tls' });
      assert.deepEqual(mailbox, []);
      assert.equal(await db.auditEntry.count({ where: { action: { startsWith: 'email.' } } }), 0);
      for (let index = 0; index < 5; index++)
        await assert.rejects(sendSmtpTest(owner.id, { revision: 0 }), { status: 409 });
      await assert.rejects(sendSmtpTest(owner.id, { revision: 0 }), { status: 429 });
    }
  );

  database(
    'turning verification back on revokes unverified sessions and supports recovery',
    async (db) => {
      const first = await signup(address('settings-owner'));
      const cookie = first.headers.getSetCookie()[0]!.split(';')[0];
      const headers = new Headers({ cookie, host: appHost, origin: appOrigin });
      const owner = await db.user.findUniqueOrThrow({
        where: { email: address('settings-owner') }
      });
      const update = { currentPassword: password };

      await changeVerification(owner.id, headers, {
        ...update,
        revision: 0,
        verificationRequired: false
      });
      await assert.rejects(
        changeVerification(owner.id, headers, {
          ...update,
          revision: (await emailSettingsView()).revision,
          verificationRequired: true
        }),
        { status: 409 }
      );
      await saveSmtp(owner.id, headers, {
        ...testSmtp,
        ...update,
        revision: (await emailSettingsView()).revision,
        port: '587',
        fromName: ''
      });
      const email = address('needs-verification');
      const token = await invite(owner.id, 'needs-verification');
      const signUp = await authPost(
        'sign-up/email',
        { email, name: 'Team member', password },
        inviteCookieName + '=' + token
      );
      assert.equal(signUp.status, 200);
      const staff = await db.user.findUniqueOrThrow({ where: { email } });
      assert.equal(staff.emailVerified, false);
      await acceptInvitation(staff.id, token);
      assert.ok(await db.session.count({ where: { userId: staff.id } }));

      await changeVerification(owner.id, headers, {
        ...update,
        revision: (await emailSettingsView()).revision,
        verificationRequired: true
      });
      assert.equal(await db.session.count({ where: { userId: staff.id } }), 0);
      assert.ok(await db.session.count({ where: { userId: owner.id } }));
      await authPost('request-password-reset', { email });
      const reset = emailed(email, /reset=([\w-]+)/);
      assert.ok(reset);
      assert.equal(
        (await authPost('reset-password', { token: reset, newPassword: password })).status,
        200
      );
      assert.equal(
        (await db.user.findUniqueOrThrow({ where: { id: staff.id } })).emailVerified,
        true
      );
      assert.equal((await authPost('sign-in/email', { email, password })).status, 200);
    }
  );

  database(
    'unchanged normalized values preserve revision and audit while stale writes still conflict',
    async (db) => {
      await createOwner(db);
      const draft = {
        name: 'Exact amounts',
        startDate: null,
        endDate: null,
        revenueTarget: '999999999999999.123',
        expenseBudget: '12.300'
      };
      const created = await saveEvent('owner', draft);
      const unchanged = await saveEvent(
        'owner',
        {
          ...draft,
          name: ' Exact amounts ',
          revenueTarget: '999999999999999.123',
          expenseBudget: '12.3',
          revision: 0
        },
        created.id
      );
      assert.equal(unchanged.revision, 0);
      assert.equal(await db.auditEntry.count({ where: { action: 'event.updated' } }), 0);
      const changed = await saveEvent(
        'owner',
        { ...draft, revenueTarget: '999999999999999.124', revision: 0 },
        created.id
      );
      assert.equal(changed.revision, 1);
      assert.equal(await db.auditEntry.count({ where: { action: 'event.updated' } }), 1);
      await assert.rejects(saveEvent('owner', { ...draft, revision: 0 }, created.id), {
        status: 409
      });
      await assert.rejects(
        saveEvent(
          'owner',
          { ...draft, revenueTarget: '999999999999999.124', revision: 0 },
          created.id
        ),
        { status: 409 }
      );
    }
  );

  database(
    'an abandoned setup keeps its locale and its old owner invitation cannot be used',
    async (db) => {
      await db.organization.create({
        data: {
          id: organizationId,
          name: 'Abandoned setup',
          currency: 'INR',
          timezone: 'Asia/Kolkata'
        }
      });
      const { token, ...link } = newInvitationLink();
      const oldOwner = await createUser(db, 'previous');
      await db.invitation.create({
        data: { organizationId, email: oldOwner.email, role: 'OWNER', ...link }
      });
      await assert.rejects(acceptInvitation(oldOwner.id, token), { status: 409 });
      await assert.rejects(
        authPost(
          'sign-up/email',
          { email: oldOwner.email, name: 'Previous owner', password },
          inviteCookieName + '=' + token
        ),
        { status: 403 }
      );
      assert.equal((await signup(oldOwner.email)).status, 409);
      assert.equal((await db.organization.findFirstOrThrow()).name, 'Abandoned setup');
      assert.equal(await db.membership.count(), 0);

      assert.equal((await signup(address('replacement'))).status, 201);
      assert.deepEqual(await db.organization.findFirstOrThrow(), {
        id: organizationId,
        name: organization.name,
        currency: 'INR',
        timezone: 'Asia/Kolkata'
      });
      assert.equal(await db.membership.count(), 1);
    }
  );

  database(
    'temporary email verification bypass covers invitation signup and password reset',
    async (db) => {
      await createOwner(db);
      await db.emailSettings.update({
        where: { organizationId },
        data: { verificationRequired: false }
      });

      const email = address('new-staff');
      const token = await invite('owner', 'new-staff');
      const cookie = inviteCookieName + '=' + token;
      const response = (await authPost(
        'sign-up/email',
        { email, name: 'New staff', password },
        cookie
      )) as Response;
      assert.equal(response.status, 200);
      assert.ok((await response.json()).token);
      assert.equal(mailbox.length, 1);

      const staff = await db.user.findUniqueOrThrow({ where: { email } });
      await assert.rejects(acceptInvitation('owner', token), { status: 403 });
      await acceptInvitation(staff.id, token);
      assert.equal((await activeMembership(db, staff.id))?.role, 'STAFF');
      await assert.rejects(authPost('send-verification-email', { email }), { status: 404 });
      await assert.rejects(
        authEndpoint({
          params: {},
          query: {},
          body: undefined,
          request: new Request(appOrigin + '/api/auth/verify-email', {
            headers: { host: appHost }
          })
        }),
        { status: 404 }
      );

      await authPost('request-password-reset', { email });
      const reset = emailed(email, /reset=([\w-]+)/);
      assert.ok(reset);
      const resetResponse = (await authPost('reset-password', {
        token: reset,
        newPassword: password
      })) as Response;
      assert.equal(resetResponse.status, 200);
      assert.equal((await db.user.findUniqueOrThrow({ where: { email } })).emailVerified, false);
    }
  );

  database('invitations sent at the same moment all succeed', async (db) => {
    await createOwner(db);
    for (let round = 0; round < 10; round++) {
      assertAllSucceeded(
        await Promise.allSettled(
          [0, 1, 2].map((n) =>
            createInvitation('owner', {
              email: address(`r${round}-${n}`),
              role: 'STAFF',
              grants: []
            })
          )
        )
      );
    }
    assert.equal(await db.invitation.count(), 30);
  });

  database(
    'only the verified account on the invitation can enroll and receive its grants',
    async (db) => {
      await createOwner(db);
      await createUser(db, 'invited', false);
      await createUser(db, 'other');
      const event = await saveEvent('owner', { name: 'First', startDate: null, endDate: null });
      const grant = { eventId: event.id, permission: 'CHECK_IN' };
      await createInvitation('owner', {
        email: address('invited'),
        role: 'STAFF',
        grants: [grant]
      });
      const token = invitationLink('invited');

      for (const userId of ['other', 'invited']) {
        await assert.rejects(acceptInvitation(userId, token), { status: 403 });
        const invitation = await db.invitation.findFirstOrThrow({
          where: { email: address('invited') }
        });
        assert.equal(invitation.acceptedAt, null);
        assert.equal(invitation.acceptedById, null);
        assert.equal(
          await db.membership.count({ where: { userId: { in: ['invited', 'other'] } } }),
          0
        );
        assert.equal(await db.eventGrant.count(), 0);
      }

      await db.user.update({ where: { id: 'invited' }, data: { emailVerified: true } });
      await acceptInvitation('invited', token);
      const accepted = await db.invitation.findFirstOrThrow({
        where: { email: address('invited') }
      });
      assert.ok(accepted.acceptedAt);
      assert.equal(accepted.acceptedById, 'invited');
      const member = await db.membership.findFirstOrThrow({ where: { userId: 'invited' } });
      assert.equal(member.role, 'STAFF');
      assert.deepEqual(await db.eventGrant.findMany({ where: { membershipId: member.id } }), [
        { ...grant, membershipId: member.id }
      ]);
      const entry = await db.auditEntry.findFirstOrThrow({
        where: { action: 'membership.created', targetId: member.id }
      });
      assert.deepEqual(entry.affectedEventIds, [event.id]);
    }
  );

  database('opening a rejected link clears the previously opened invitation cookie', async (db) => {
    await createOwner(db);
    const pending = await invite('owner', 'pending');
    const expired = await invite('owner', 'expired');
    await db.invitation.updateMany({
      where: { email: address('expired') },
      data: { expiresAt: new Date(0) }
    });

    const response = await openInvitation(
      new Request(appOrigin + '/api/invitations/open', {
        method: 'POST',
        headers: {
          origin: appOrigin,
          host: appHost,
          'content-type': 'application/json',
          'X-ExpoOS-Request': '1',
          cookie: inviteCookieName + '=' + pending
        },
        body: JSON.stringify({ token: expired })
      })
    );

    assert.equal(response.status, 409);
    const cookie = response.headers.get('set-cookie');
    assert.ok(cookie);
    assert.ok(cookie.startsWith(inviteCookieName + '=;'));
    assert.match(cookie, /Max-Age=0/);
  });

  database(
    'access audit entries link changed and removed grants to the affected events',
    async (db) => {
      await createOwner(db);
      const [first, second, third] = await Promise.all(
        ['First', 'Second', 'Third'].map((name) =>
          saveEvent('owner', { name, startDate: null, endDate: null })
        )
      );
      const membershipId = await join(db, 'owner', 'staff', 'STAFF');
      const fixedGrant = { eventId: second.id, permission: 'CHECK_IN' };
      await changeMembership('owner', membershipId, 0, {
        role: 'STAFF',
        grants: [{ eventId: first.id, permission: 'SALES' }, fixedGrant]
      });
      await changeMembership('owner', membershipId, 1, {
        role: 'STAFF',
        grants: [{ eventId: third.id, permission: 'SALES' }, fixedGrant]
      });

      for (const eventId of [first.id, third.id]) {
        const entries = await db.auditEntry.findMany({
          where: { action: 'membership.updated', affectedEventIds: { has: eventId } }
        });
        assert.ok(
          entries.some(
            (entry) =>
              entry.affectedEventIds.includes(first.id) &&
              entry.affectedEventIds.includes(third.id) &&
              !entry.affectedEventIds.includes(second.id)
          )
        );
      }
      await changeMembership('owner', membershipId, 2);
      const removal = await db.auditEntry.findFirstOrThrow({
        where: { action: 'membership.removed', affectedEventIds: { has: second.id } }
      });
      assert.deepEqual(removal.affectedEventIds.toSorted(), [second.id, third.id].toSorted());
    }
  );

  database('rejects a stale access form after another manager revokes a grant', async (db) => {
    await createOwner(db);
    await join(db, 'owner', 'manager', 'ADMIN');
    const memberId = await join(db, 'owner', 'staff', 'STAFF');
    const { id: eventId } = await saveEvent('owner', {
      name: 'First',
      startDate: null,
      endDate: null
    });
    const sales = { eventId, permission: 'SALES' };
    const checkIn = { eventId, permission: 'CHECK_IN' };
    await changeMembership('owner', memberId, 0, { role: 'STAFF', grants: [sales] });
    await changeMembership('owner', memberId, 1, { role: 'STAFF', grants: [] });

    await assert.rejects(
      changeMembership('manager', memberId, 1, { role: 'STAFF', grants: [sales, checkIn] }),
      {
        status: 409
      }
    );
    assert.equal(await db.eventGrant.count({ where: { membershipId: memberId } }), 0);

    await changeMembership('manager', memberId, 2, { role: 'STAFF', grants: [checkIn] });
    assert.deepEqual(await db.eventGrant.findMany({ where: { membershipId: memberId } }), [
      { ...checkIn, membershipId: memberId }
    ]);
  });

  database(
    'admin enrollment, promotion, and removal are recorded against every existing event',
    async (db) => {
      await createOwner(db);
      const first = await saveEvent('owner', { name: 'First', startDate: null, endDate: null });
      const second = await saveEvent('owner', { name: 'Second', startDate: null, endDate: null });
      const admin = await join(db, 'owner', 'manager', 'ADMIN');
      const staff = await join(db, 'owner', 'staff', 'STAFF');

      await changeMembership('owner', staff, 0, { role: 'ADMIN', grants: [] });
      await changeMembership('owner', admin, 0);

      const actions = ['membership.created', 'membership.updated', 'membership.removed'];
      for (const { id: eventId } of [first, second]) {
        for (const action of actions) {
          const { rows } = await auditPage(db, { eventId, action });
          assert.equal(rows.length, 1);
        }
      }
    }
  );

  database(
    'filtered activity keeps matching entries across tied-timestamp cursor pages',
    async (db) => {
      await createOwner(db);
      const first = await saveEvent('owner', { name: 'First', startDate: null, endDate: null });
      const second = await saveEvent('owner', { name: 'Second', startDate: null, endDate: null });
      const at = new Date('2027-01-01T00:00:00Z');
      const entry = { organizationId: 1, actorName: 'System', createdAt: at };
      const ids = [1, 2, 3, 4, 5].map((n) => 'testaudit' + String(n).padStart(20, '0'));
      await db.auditEntry.createMany({
        data: ids.map((id, index) => ({
          ...entry,
          id,
          action: index === 2 ? 'membership.created' : 'membership.updated',
          eventId: index === 0 ? first.id : undefined,
          affectedEventIds: index === 1 ? [second.id] : [first.id]
        }))
      });
      const filters = { eventId: first.id, action: 'membership.updated' };
      const firstPage = await auditPage(db, filters, 2);
      assert.deepEqual(
        firstPage.rows.map((row) => row.id),
        [ids[4], ids[3]]
      );
      assert.equal(firstPage.nextCursor, ids[3]);
      const nextPage = await auditPage(db, { ...filters, after: firstPage.nextCursor }, 2);
      assert.deepEqual(
        nextPage.rows.map((row) => row.id),
        [ids[0]]
      );
      assert.equal(nextPage.nextCursor, undefined);
      const foreignCursor = await auditPage(db, { ...filters, after: ids[2] }, 2);
      assert.deepEqual(
        foreignCursor.rows.map((row) => row.id),
        [ids[4], ids[3]]
      );
    }
  );

  database(
    'stale organization and event edits preserve newer timezone and date changes',
    async (db) => {
      await createOwner(db);
      const original = organization;
      await updateOrganization('owner', { ...original, timezone: 'Asia/Kolkata', original });
      await assert.rejects(
        updateOrganization('owner', { ...original, name: 'Renamed', original }),
        { status: 409 }
      );
      const current = await db.organization.findFirstOrThrow();
      assert.equal(current.timezone, 'Asia/Kolkata');
      assert.equal(current.name, original.name);

      const originalEvent = { name: 'Current event', startDate: null, endDate: null };
      const { id } = await saveEvent('owner', originalEvent);
      await saveEvent(
        'owner',
        {
          ...originalEvent,
          revision: 0,
          startDate: '2027-02-05',
          endDate: '2027-02-06'
        },
        id
      );
      await assert.rejects(
        saveEvent('owner', { ...originalEvent, revision: 0, name: 'Stale rename' }, id),
        { status: 409 }
      );
      const fresh = await db.event.findUniqueOrThrow({ where: { id } });
      assert.equal(fresh.startDate?.toISOString().slice(0, 10), '2027-02-05');
      assert.equal(fresh.name, originalEvent.name);
    }
  );

  database(
    'a resent invitation is revoked when its current sender loses admin access',
    async (db) => {
      await createOwner(db);
      const manager = await join(db, 'owner', 'manager', 'ADMIN');
      await createUser(db, 'prospect');
      const ownerLink = await invite('owner', 'prospect');
      await invite('owner', 'unrelated');
      const record = await db.invitation.findFirstOrThrow({
        where: { email: address('prospect') }
      });
      await db.invitation.update({ where: { id: record.id }, data: { expiresAt: new Date(0) } });
      await manageInvitation('manager', record.id, 'resend');
      const resentLink = invitationLink('prospect');
      assert.notEqual(ownerLink, resentLink);
      await changeMembership('owner', manager, 0);
      await assert.rejects(acceptInvitation('prospect', resentLink), { status: 409 });
      assert.equal(
        await db.invitation.count({ where: { email: address('unrelated'), revokedAt: null } }),
        1
      );
    }
  );

  database(
    'event-filtered activity includes each stage of the invitation lifecycle',
    async (db) => {
      await createOwner(db);
      await createUser(db, 'prospect');
      const { id: eventId } = await saveEvent('owner', {
        name: 'First',
        startDate: null,
        endDate: null
      });
      const draft = {
        email: address('prospect'),
        role: 'STAFF',
        grants: [{ eventId, permission: 'SALES' }]
      };
      await createInvitation('owner', draft);
      const record = await db.invitation.findFirstOrThrow({ where: { email: draft.email } });
      await manageInvitation('owner', record.id, 'resend');
      await manageInvitation('owner', record.id, 'revoke');
      await createInvitation('owner', draft);
      await acceptInvitation('prospect', invitationLink('prospect'));

      for (const action of [
        'invitation.created',
        'invitation.resent',
        'invitation.revoked',
        'invitation.accepted'
      ]) {
        const { rows } = await auditPage(db, { action, eventId });
        assert.equal(rows.length, action === 'invitation.created' ? 2 : 1);
      }
    }
  );

  database('one address receives at most five invitation emails an hour', async (db) => {
    await createOwner(db);
    await invite('owner', 'target');
    const record = await db.invitation.findFirstOrThrow();
    for (let sent = 1; sent < 5; sent++) await manageInvitation('owner', record.id, 'resend');
    await assert.rejects(manageInvitation('owner', record.id, 'resend'), { status: 429 });
    assert.equal(mailbox.length, 5);

    // Revoking and inviting again does not reset the count.
    await manageInvitation('owner', record.id, 'revoke');
    await assert.rejects(invite('owner', 'target'), { status: 429 });
    await invite('owner', 'someone-else');

    await db.rateLimit.updateMany({ data: { lastRequest: 0 } });
    await invite('owner', 'target');
    assert.equal(mailbox.length, 7);
  });

  database('different people can accept at the same moment', async (db) => {
    await createOwner(db);
    const people: [string, string][] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      await createUser(db, id);
      people.push([id, await invite('owner', id)]);
    }
    assertAllSucceeded(
      await Promise.allSettled(people.map(([id, token]) => acceptInvitation(id, token)))
    );
    assert.equal(await db.membership.count({ where: { role: 'STAFF' } }), 5);
  });

  database('removing or demoting an admin revokes the invitations they sent', async (db) => {
    await createOwner(db);
    const removed = await join(db, 'owner', 'removed', 'ADMIN');
    const demoted = await join(db, 'owner', 'demoted', 'ADMIN');
    await createUser(db, 'alt');
    const alt = await invite('removed', 'alt');
    await invite('demoted', 'second');
    await invite('owner', 'keep');

    await changeMembership('owner', removed, 0);
    await changeMembership('owner', demoted, 0, { role: 'STAFF', grants: [] });

    const pending = await db.invitation.findMany({
      where: { acceptedAt: null, revokedAt: null },
      select: { email: true }
    });
    assert.deepEqual(pending, [{ email: address('keep') }]);
    await assert.rejects(acceptInvitation('alt', alt), { status: 409 });
  });

  database('an invited account that never verified its email can recover and join', async (db) => {
    await createOwner(db);
    await createUser(db, 'forgetful', false);
    const token = await invite('owner', 'forgetful');

    await authPost('request-password-reset', { email: address('forgetful') });
    const reset = emailed(address('forgetful'), /reset=([\w-]+)/);
    assert.ok(reset, 'no password reset email was sent');
    const response = (await authPost('reset-password', {
      newPassword: password,
      token: reset
    })) as Response;
    assert.equal(response.status, 200);

    await acceptInvitation('forgetful', token);
    assert.ok(await activeMembership(db, 'forgetful'));
  });

  database('a committed reset still succeeds if email verification must be retried', async (db) => {
    await createOwner(db);
    await createUser(db, 'retry-verify', false);
    await invite('owner', 'retry-verify');
    await authPost('request-password-reset', { email: address('retry-verify') });
    const token = emailed(address('retry-verify'), /reset=([\w-]+)/);
    assert.ok(token);

    await db.$executeRaw`
      CREATE FUNCTION expoos_test_fail_verify() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."emailVerified" AND NEW.id = 'retry-verify' THEN
          RAISE EXCEPTION 'verification temporarily unavailable';
        END IF;
        RETURN NEW;
      END;
      $$
    `;
    try {
      await db.$executeRaw`
        CREATE TRIGGER expoos_test_fail_verify BEFORE UPDATE ON "User"
        FOR EACH ROW EXECUTE FUNCTION expoos_test_fail_verify()
      `;
      const response = (await authPost('reset-password', {
        token,
        newPassword: password
      })) as Response;
      assert.equal(response.status, 200);
      const user = await db.user.findUniqueOrThrow({ where: { id: 'retry-verify' } });
      assert.equal(user.emailVerified, false);
      const account = await db.account.findFirstOrThrow({
        where: { userId: user.id, providerId: 'credential' }
      });
      assert.ok(account.password);
    } finally {
      await db.$executeRaw`DROP TRIGGER IF EXISTS expoos_test_fail_verify ON "User"`;
      await db.$executeRaw`DROP FUNCTION expoos_test_fail_verify()`;
    }
  });

  database('an unverified address without an invitation gets no reset email', async (db) => {
    await createOwner(db);
    await createUser(db, 'stranger', false);
    await authPost('request-password-reset', { email: address('stranger') });
    assert.equal(mailbox.length, 0);
  });

  database('account creation is limited to the invited address', async (db) => {
    await createOwner(db);
    const token = await invite('owner', 'newcomer');
    const cookie = inviteCookieName + '=' + token;
    const signUp = (email: string) =>
      authPost('sign-up/email', { email, name: 'New', password }, cookie);

    await assert.rejects(signUp(address('someone-else')), { status: 403 });
    assert.equal(((await signUp(address('newcomer'))) as Response).status, 200);
    assert.equal(await db.user.count(), 2);
  });

  database(
    'concurrent event writers cannot overwrite the same revision or duplicate slugs',
    async (db) => {
      await createOwner(db);
      const draft = { name: 'Annual Expo', startDate: null, endDate: null };
      const pair = await Promise.all([saveEvent('owner', draft), saveEvent('owner', draft)]);
      assert.deepEqual((await db.event.findMany()).map((e) => e.slug).toSorted(), [
        'annual-expo',
        'annual-expo-2'
      ]);
      const updates = await Promise.allSettled(
        ['London', 'Paris'].map((city) =>
          saveEvent('owner', { ...draft, revision: 0, city }, pair[0].id)
        )
      );
      assert.equal(updates.filter((result) => result.status === 'fulfilled').length, 1);
      const conflict = updates.find((result) => result.status === 'rejected');
      assert.equal(conflict?.reason.status, 409);
      assert.equal(await db.auditEntry.count({ where: { action: 'event.updated' } }), 1);
    }
  );

  database('scoped managers lose management but retain unrelated staff grants', async (db) => {
    await createOwner(db);
    const managerId = await join(db, 'owner', 'editor', 'STAFF');
    const draft = { name: 'Fair', startDate: null, endDate: null };
    const a = await saveEvent('owner', { ...draft, managerId });
    const b = await saveEvent('owner', draft);
    await changeMembership('owner', managerId, 0, {
      role: 'STAFF',
      grants: [{ eventId: b.id, permission: 'CHECK_IN' }]
    });
    const list = async () => workspaceEvents((await activeMembership(db, 'editor'))!);
    assert.deepEqual(
      (await list()).map((e) => e.areas),
      [
        ['overview', 'check-in', 'tickets'],
        ['check-in', 'attendees']
      ]
    );
    await assert.rejects(saveEvent('editor', { ...draft, revision: 0, managerId: null }, a.id), {
      status: 403
    });
    await assert.rejects(saveEvent('editor', { ...draft, revision: 0 }, b.id), { status: 404 });
    await saveEvent(
      'editor',
      {
        ...draft,
        revision: 0,
        status: 'PLANNING',
        revenueTarget: '123456789012345.123',
        expenseBudget: '0'
      },
      a.id
    );
    assert.equal(
      (await db.event.findUniqueOrThrow({ where: { id: a.id } })).revenueTarget?.toFixed(),
      '123456789012345.123'
    );
    await saveEvent('owner', { ...draft, revision: 1, managerId: null }, a.id);
    assert.deepEqual(
      (await list()).map((e) => e.id),
      [b.id]
    );
    await assert.rejects(saveEvent('editor', { ...draft, revision: 2 }, a.id), { status: 404 });
    await saveEvent('owner', { ...draft, revision: 2, managerId }, a.id);
    await changeMembership('owner', managerId, 1);
    assert.equal((await db.event.findUniqueOrThrow({ where: { id: a.id } })).managerId, null);
  });

  database('create-event branding is saved atomically with the event', async (db) => {
    await createOwner(db);
    await createUser(db, 'staff');
    await db.membership.create({ data: { organizationId, userId: 'staff', role: 'STAFF' } });
    const form = new FormData();
    form.set(
      'details',
      JSON.stringify({
        name: 'Event with branding',
        status: 'PUBLISHED',
        startDate: '2027-02-01',
        endDate: '2027-02-02'
      })
    );
    const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: 'red' } })
      .png()
      .toBuffer();
    const image = new Blob([Uint8Array.from(png)], { type: 'image/png' });
    form.set('logo', image, 'logo.png');
    form.set('banner', new Blob(['invalid']), 'bad.png');
    await assert.rejects(createEventWithImages('staff', form), { status: 403 });
    await assert.rejects(createEventWithImages('owner', form), { status: 400, message: /Banner/ });
    assert.equal(await db.event.count(), 0);
    assert.equal(await db.eventImage.count(), 0);

    form.set('banner', image, 'banner.png');
    const saved = await createEventWithImages('owner', form);
    assert.equal(saved.revision, 0);
    const entry = await db.auditEntry.findFirstOrThrow({ where: { action: 'event.created' } });
    assert.partialDeepStrictEqual(entry.details, { logo: 'Uploaded', banner: 'Uploaded' });
    for (const kind of ['logo', 'banner']) {
      assert.equal(
        (await sharp(await readImage('owner', saved.id, kind)).metadata()).format,
        'webp'
      );
      assert.equal((await publicEvent(saved.slug, kind)).status, 200);
    }
  });

  database(
    'public API and WebP assets follow publication history and revision locks',
    async (db) => {
      await createOwner(db);
      const draft = { name: 'Trade Fair', startDate: null, endDate: null };
      const { id } = await saveEvent('owner', draft);
      const slug = 'trade-fair';
      const dates = { startDate: '2027-02-01', endDate: '2027-02-02' };
      const edit = (revision: number, status: string, extra = {}) =>
        saveEvent('owner', { ...draft, ...dates, revision, status, ...extra }, id);
      const visibility = async (code: number) => {
        for (const kind of [undefined, 'logo']) {
          const result = await publicEvent(slug, kind);
          assert.equal(result.status, code);
          assert.equal(result.headers.get('access-control-allow-origin'), '*');
          assert.equal(result.headers.get('cache-control'), 'no-store');
        }
      };
      await assert.rejects(saveEvent('owner', { ...draft, slug }), { status: 409 });
      await assert.rejects(edit(0, 'LIVE', draft), { status: 400 });
      await assert.rejects(edit(0, 'PUBLISHED', draft), { status: 400 });
      await assert.rejects(edit(0, 'DRAFT', { expenseBudget: '-1' }), { status: 400 });
      const form = new FormData();
      form.set('revision', '0');
      form.set('file', new Blob(['not a JPEG']), 'bad.jpg');
      await assert.rejects(saveImage('owner', id, 'logo', form), { status: 400 });
      const animated = await readFile('tests/fixtures/animated.png');
      const metadata = await sharp(animated).metadata();
      assert.equal(metadata.format, 'png');
      assert.equal(metadata.pages, undefined);
      assert.equal((animated.toString('latin1').match(/fcTL/g) ?? []).length, 2);
      form.set('file', new Blob([new Uint8Array(animated)]), 'animated.png');
      await assert.rejects(saveImage('owner', id, 'logo', form), { status: 400 });
      const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: 'red' } })
        .png()
        .toBuffer();
      form.set('file', new Blob([Uint8Array.from(png)]), 'logo.png');
      await saveImage('owner', id, 'logo', form);
      await assert.rejects(saveImage('owner', id, 'logo', form), { status: 409 });
      assert.equal((await sharp(await readImage('owner', id, 'logo')).metadata()).format, 'webp');
      await visibility(404);
      await edit(1, 'CANCELLED');
      await visibility(404);
      await edit(2, 'PUBLISHED', { expectedAttendance: 100, revenueTarget: '22.00' });
      await visibility(200);
      const body = await (await publicEvent(slug)).json();
      assert.deepEqual(Object.keys(body).toSorted(), [
        'bannerUrl',
        'city',
        'country',
        'currency',
        'endDate',
        'logoUrl',
        'name',
        'slug',
        'startDate',
        'status',
        'timezone',
        'venue'
      ]);
      assert.equal(body.logoUrl, appOrigin + '/api/public/events/trade-fair/logo');
      await edit(3, 'DRAFT');
      await visibility(404);
      await assert.rejects(edit(4, 'PLANNING', { slug: 'new-url' }), { status: 409 });
      await edit(4, 'COMPLETED');
      await visibility(200);
      await edit(5, 'CANCELLED');
      await visibility(200);
      await edit(6, 'PLANNING');
      await visibility(404);
      await edit(7, 'LIVE');
      await visibility(200);
      form.delete('file');
      form.set('remove', '1');
      form.set('revision', '8');
      await saveImage('owner', id, 'logo', form);
      assert.equal((await publicEvent(slug, 'logo')).status, 404);
      assert.equal(await db.eventImage.count(), 0);
    }
  );

  database('staff see only assigned events and cannot manage the workspace', async (db) => {
    await createOwner(db);
    const first = await saveEvent('owner', { name: 'First', startDate: null, endDate: null });
    const second = await saveEvent('owner', { name: 'Second', startDate: null, endDate: null });
    const staff = await join(db, 'owner', 'staff', 'STAFF');
    await changeMembership('owner', staff, 0, {
      role: 'STAFF',
      grants: [{ eventId: first.id, permission: 'CHECK_IN' }]
    });

    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } })
      .png()
      .toBuffer();
    for (const event of [first, second]) {
      const form = new FormData();
      form.set('revision', '0');
      form.set('file', new Blob([new Uint8Array(png)]), 'logo.png');
      await saveImage('owner', event.id, 'logo', form);
    }
    assert.equal(
      (await sharp(await readImage('staff', first.id, 'logo')).metadata()).format,
      'webp'
    );
    await assert.rejects(readImage('staff', second.id, 'logo'), { status: 404 });

    const events = await workspaceEvents((await activeMembership(db, 'staff'))!);
    assert.deepEqual(
      events.map(({ id, name, areas, canManage }) => ({ id, name, areas, canManage })),
      [{ id: first.id, name: 'First', areas: ['check-in', 'attendees'], canManage: false }]
    );
    await assert.rejects(invite('staff', 'friend'), { status: 403 });
    await assert.rejects(saveEvent('staff', { name: 'Third', startDate: null, endDate: null }), {
      status: 403
    });
  });

  database(
    'companies share identity across events and keep Sales reads event-scoped',
    async (db) => {
      await createOwner(db);
      const [dubai, london, mumbai] = await Promise.all(
        ['Dubai', 'London', 'Mumbai'].map((name) =>
          saveEvent('owner', { name, city: name, startDate: null, endDate: null })
        )
      );
      const sales = await join(db, 'owner', 'sales', 'STAFF');
      const checkIn = await join(db, 'owner', 'check-in', 'STAFF');
      await changeMembership('owner', sales, 0, {
        role: 'STAFF',
        grants: [{ eventId: dubai.id, permission: 'SALES' }]
      });
      await changeMembership('owner', checkIn, 0, {
        role: 'STAFF',
        grants: [{ eventId: dubai.id, permission: 'CHECK_IN' }]
      });

      assert.deepEqual(
        (await workspaceEvents((await activeMembership(db, 'sales'))!)).map(({ id, areas }) => ({
          id,
          areas
        })),
        [{ id: dubai.id, areas: ['leads', 'companies', 'deliverables'] }]
      );

      const fields = {
        name: 'FTMO',
        website: 'www.ftmo.example',
        email: 'info@ftmo.example',
        industry: 'Trading',
        country: 'CZ',
        whatsapp: '+420 123 456 789',
        managerId: sales,
        billingTaxId: 'private-tax-id'
      };
      const attempts = await Promise.all([
        saveCompany('owner', fields, false),
        saveCompany('owner', fields, false)
      ]);
      const created = attempts.find((result) => result.saved);
      if (!created?.saved) throw new Error('Expected a shared company');
      const companyId = created.company.id;
      assert.equal(attempts.filter((result) => result.saved).length, 1);
      const duplicate = await saveCompany(
        'owner',
        { name: 'Different label', website: 'ftmo.example/contact' },
        false
      );
      assert.equal(duplicate.saved, false);
      assert.equal((await listCompanies('owner', { q: '%', country: 'CZ' })).items.length, 0);
      // Filters match the whole value, so wildcard characters are plain text.
      assert.equal((await listCompanies('owner', { country: 'C_' })).items.length, 0);
      assert.equal((await listCompanies('owner', { industry: '%' })).items.length, 0);
      assert.equal(
        (await listCompanies('owner', { q: 'https://ftmo.example', country: 'cz' })).items.length,
        1
      );
      await assert.rejects(saveCompany('sales', fields, false), { status: 403 });

      const ana = await saveContact(
        'owner',
        { companyId, name: 'Ana', email: 'ANA@ftmo.example' },
        false
      );
      const dev = await saveContact(
        'owner',
        { companyId, name: 'Dev', email: 'dev@ftmo.example' },
        false
      );
      await assert.rejects(
        saveContact(
          'owner',
          { companyId, name: 'Duplicate person', email: 'ana@ftmo.example' },
          false
        ),
        { status: 409 }
      );

      const [link, retry] = await Promise.all([
        saveParticipation('sales', dubai.id, { companyId, role: 'SPONSOR' }),
        saveParticipation('sales', dubai.id, { companyId, role: 'SPONSOR' })
      ]);
      assert.deepEqual(link, retry);
      await saveParticipation('owner', london.id, { companyId, role: 'EXHIBITOR' });
      await saveParticipation('owner', mumbai.id, { companyId, role: 'BOTH' });
      assert.equal(await db.companyEvent.count(), 3);
      await assert.rejects(
        assignEventContacts('sales', dubai.id, {
          companyId,
          revision: link.revision,
          contactIds: [ana.id]
        }),
        { status: 403 }
      );
      await assignEventContacts('owner', dubai.id, {
        companyId,
        revision: link.revision,
        contactIds: [ana.id]
      });
      await assert.rejects(
        logInteraction(
          'sales',
          { companyId, contactId: dev.id, channel: 'CALL', summary: 'Hidden contact' },
          dubai.id
        ),
        { status: 400 }
      );
      await logInteraction('owner', {
        companyId,
        channel: 'NOTE',
        summary: 'Private relationship note'
      });
      await logInteraction(
        'owner',
        { companyId, channel: 'NOTE', summary: 'London only' },
        london.id
      );
      await logInteraction(
        'sales',
        {
          companyId,
          contactId: ana.id,
          channel: 'EMAIL',
          summary: 'Dubai only',
          authorName: 'Spoofed author'
        },
        dubai.id
      );

      const picker = await eventCompanies('sales', dubai.id, { q: 'ftmo' }, 'search');
      assert.deepEqual(Object.keys(picker.items[0]!).toSorted(), [
        'id',
        'link',
        'name',
        'websiteDomain'
      ]);
      const scoped = await eventCompany('sales', companyId, dubai.id);
      assert.deepEqual(
        scoped.contacts.map(({ email }) => email),
        ['ana@ftmo.example']
      );
      assert.equal('billingTaxId' in scoped.company, false);
      const scopedNotes = await listInteractions('sales', companyId, undefined, dubai.id);
      assert.deepEqual(
        scopedNotes.items.map(({ authorName, summary }) => [authorName, summary]),
        [['sales', 'Dubai only']]
      );
      await assert.rejects(companyProfile('sales', companyId), { status: 403 });
      await assert.rejects(eventCompany('sales', companyId, london.id), { status: 404 });
      await assert.rejects(eventCompanies('check-in', dubai.id, {}, 'search'), { status: 404 });
      await assert.rejects(sponsorshipRevenue('sales', companyId, undefined, dubai.id), {
        status: 403
      });
      await assert.rejects(sponsorshipReceipts('sales', dubai.id, { companyId, currency: 'USD' }), {
        status: 403
      });

      const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } })
        .png()
        .toBuffer();
      const form = new FormData();
      form.set('revision', '0');
      form.set('file', new Blob([new Uint8Array(png)]), 'logo.png');
      const updated = await saveCompanyLogo('owner', companyId, form);
      assert.equal(
        (await sharp(await companyLogo('sales', companyId, dubai.id)).metadata()).format,
        'webp'
      );
      await assert.rejects(companyLogo('sales', companyId), { status: 403 });

      assert.deepEqual(
        (await listContacts('owner', companyId, ana.id)).items.map((contact) => contact.id),
        [dev.id]
      );
      const after = companyCursor({ id: companyId, normalizedName: 'ftmo' });
      assert.deepEqual((await listCompanies('owner', { after })).items, []);
      assert.deepEqual((await eventCompanies('sales', dubai.id, { after }, 'search')).items, []);
      await archiveContact('owner', companyId, ana.id, ana.revision, true);
      await assert.rejects(listContacts('owner', companyId, ana.id), { status: 409 });
      const archivedContacts = await listContacts('owner', companyId, undefined, true);
      assert.equal(archivedContacts.items[0]?.id, ana.id);
      assert.ok(archivedContacts.items[0]?.archivedAt);
      assert.deepEqual((await eventCompany('sales', companyId, dubai.id)).contacts, []);
      assert.equal(
        (await listInteractions('sales', companyId, undefined, dubai.id)).items.length,
        1
      );

      const archived = await archiveCompany('owner', companyId, updated.revision, true);
      await assert.rejects(listCompanies('owner', { after }), { status: 409 });
      await assert.rejects(eventCompanies('sales', dubai.id, { after }, 'search'), {
        status: 409
      });
      assert.equal((await eventCompanies('sales', dubai.id, {}, 'search')).items.length, 0);
      const [listed] = (await eventCompanies('sales', dubai.id, {}, 'list')).items as {
        lastInteractionAt: Date | null;
        logoUrl: string | null;
      }[];
      // Only this event's history counts, and the logo URL changes with each upload.
      const [note] = (await listInteractions('sales', companyId, undefined, dubai.id)).items;
      assert.deepEqual(
        [listed?.lastInteractionAt, listed?.logoUrl],
        [
          note!.occurredAt,
          `/api/companies/logo/${companyId}?eventId=${dubai.id}&v=${archived.revision}`
        ]
      );
      assert.equal((await companyProfile('owner', companyId)).events.length, 3);
      await assert.rejects(
        logInteraction('sales', { companyId, channel: 'NOTE', summary: 'After archive' }, dubai.id),
        { status: 409 }
      );
      await archiveCompany('owner', companyId, archived.revision, false);
      await changeMembership('owner', sales, 1);
      const profile = await companyProfile('owner', companyId);
      assert.equal(profile.manager?.id, sales);
      assert.ok(profile.manager?.removedAt);
      await assert.rejects(eventCompany('sales', companyId, dubai.id), { status: 404 });
      await assert.rejects(companyLogo('sales', companyId, dubai.id), { status: 404 });
      const entries = await db.auditEntry.findMany({ where: { targetId: companyId } });
      assert.equal(
        entries.some((entry) => entry.details),
        false
      );
      assert.ok(!JSON.stringify(entries).includes('private-tax-id'));
      assert.ok(!JSON.stringify(entries).includes('Private relationship note'));
    }
  );

  database('won agreements create scoped, reviewable deliveries exactly once', async (db) => {
    await createOwner(db);
    const { id: e } = await saveEvent('owner', {
      name: 'Show',
      startDate: '2027-06-15',
      endDate: '2027-06-16'
    });
    const worker = await join(db, 'owner', 'worker', 'STAFF');
    const sales = await join(db, 'owner', 'sales', 'STAFF');
    await changeMembership('owner', sales, 0, {
      role: 'STAFF',
      grants: [{ eventId: e, permission: 'SALES' }]
    });
    const post = (op: string, data: unknown) => salesOperation('owner', e, op, data, true);
    const { company } = (await post('company', { name: 'Example Inc', role: 'SPONSOR' })) as {
      company: { id: string };
    };
    const line = {
      label: 'Passes',
      quantity: 2,
      department: 'Ops',
      ownerId: worker,
      deadlineOffsetDays: -10
    };
    const fields = {
      name: 'Gold',
      price: '100',
      currency: 'USD',
      capacity: 2,
      benefits: [],
      deliverables: [line]
    };
    await editPackages('owner', e, 'save-package', {
      ...fields,
      deliverables: [{ label: 'Logo', quantity: 1 }]
    });
    const offer = (await listPackages('owner', e)).items[0];
    const input = {
      companyId: company.id,
      name: 'Partner',
      currency: 'USD',
      value: '0',
      salespersonId: null,
      expectedClose: null,
      proposal: { packageId: offer.id, revision: 0, units: 2, unitPrice: '95' },
      requestId: randomUUID()
    };
    const { id } = (await post('save', input)) as { id: string };
    const stages = ((await salesOperation('owner', e, 'pipeline', {}, false)) as Pipeline).stages;
    const win = { id, revision: 0, stageId: stages[6].id };
    await assert.rejects(post('move', win), { status: 400 });
    assert.equal(await db.sponsorshipAssignment.count(), 0);
    await editPackages('owner', e, 'save-package', { ...fields, packageId: offer.id, revision: 0 });
    await assert.rejects(post('move', win), { status: 409 });
    await post('save', { ...input, id, revision: 0, proposal: { ...input.proposal, revision: 1 } });
    const attempts = await Promise.allSettled(
      [1, 2].map(() => post('move', { ...win, revision: 1 }))
    );
    assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
    assert.equal(await db.sponsorshipDelivery.count(), 1);
    assert.equal(await db.sponsorshipPayment.count(), 0);
    await post('move', { id, revision: 2, stageId: stages[0].id });
    await post('move', { ...win, revision: 3 });
    await db.event.update({ where: { id: e }, data: { startDate: new Date('2027-06-16') } });
    const read = async (user = 'worker') => (await listDeliveries(user, e)).items[0];
    const item = await read();
    assert.equal(item.quantity, 4);
    assert.equal(item.dealName, null);
    assert.equal((await read('sales')).dealName, 'Partner');
    assert.equal(item.deadline, '2027-06-05');
    assert.equal((await listDeliveries('owner', e, company.id)).items.length, 1);
    assert.deepEqual((await listDeliveries('owner', e, 'unrelated')).items, []);
    assert.deepEqual((await listDeliveries('worker', e, 'unrelated')).items, []);
    assert.equal(await db.sponsorshipDelivery.count(), 1);
    assert.deepEqual((await workspaceEvents((await activeMembership(db, 'worker'))!))[0].areas, [
      'deliverables'
    ]);
    await assert.rejects(salesOperation('worker', e, 'pipeline', {}, false), { status: 404 });
    const change = (revision: number, action: string, extra: object = {}, user = 'worker') =>
      changeDelivery(user, e, { id: item.id, revision, action, ...extra });
    await assert.rejects(change(0, 'progress', { status: 'COMPLETED', completed: 4 }, 'sales'), {
      status: 404
    });
    await change(0, 'progress', { status: 'CONFIRMED', completed: 0 });
    await assert.rejects(change(0, 'submit'), { status: 409 });
    await change(1, 'progress', { status: 'IN_PROGRESS', completed: 2 });
    await assert.rejects(change(2, 'submit'), { status: 400 });
    const form = new FormData();
    form.set('action', 'upload');
    form.set('id', item.id);
    form.set('revision', '2');
    form.set('requestId', randomUUID());
    form.set('file', new File(['fake'], 'bad.pdf'));
    await assert.rejects(changeDelivery('worker', e, form), { status: 400 });
    form.set('file', new File(['%PDF-1.4'], 'proof.pdf'));
    await changeDelivery('worker', e, form);
    await changeDelivery('worker', e, form);
    const files = (await read()).attachments;
    assert.equal(files.length, 1);
    assert.deepEqual((await read('sales')).attachments, []);
    await assert.rejects(downloadEvidence('sales', e, files[0].id), { status: 404 });
    await downloadEvidence('owner', e, files[0].id);
    await change(3, 'progress', { status: 'COMPLETED', completed: 4 });
    await change(4, 'submit');
    await assert.rejects(change(5, 'approve'), { status: 403 });
    await assert.rejects(change(5, 'reject', { note: '' }, 'owner'), { status: 400 });
    await change(5, 'reject', { note: 'Replace proof' }, 'owner');
    assert.equal((await read()).status, 'IN_PROGRESS');
    await change(6, 'progress', { status: 'COMPLETED', completed: 4 });
    await change(7, 'submit');
    await change(8, 'approve', {}, 'owner');
    assert.equal((await read()).approval, 'APPROVED');
    assert.deepEqual((await read('sales')).history, []);
    await assert.rejects(change(9, 'progress', { status: 'PENDING', completed: 0 }), {
      status: 409
    });
    await changeMembership('owner', worker, 0);
    const revoked = await read('owner');
    assert.equal(revoked.needsSetup, true);
    assert.equal(revoked.ownerId, null);
    assert.equal(revoked.completed, 4);
    assert.equal(revoked.attachments.length, 1);
    assert.equal((await listPackages('owner', e)).items[0].deliverables[0].ownerId, null);
    await assert.rejects(
      editPackages('owner', e, 'save-package', {
        ...fields,
        packageId: offer.id,
        revision: 1
      }),
      { status: 409 }
    );
    await assert.rejects(
      change(9, 'assign', { department: 'Ops', ownerId: worker, deadline: '2027-06-05' }, 'owner'),
      { status: 409 }
    );
    // Simulate data left by an older version when a member was removed.
    await db.sponsorshipDelivery.update({ where: { id: item.id }, data: { ownerId: worker } });
    await db.sponsorshipLine.updateMany({
      where: { packageId: offer.id, deliverable: true },
      data: { ownerId: worker }
    });
    const other = await saveEvent('owner', { name: 'Other event', startDate: null, endDate: null });
    await createInvitation('owner', {
      email: address('worker'),
      role: 'STAFF',
      grants: [{ eventId: other.id, permission: 'SALES' }]
    });
    await acceptInvitation('worker', invitationLink('worker'));
    assert.equal((await read('owner')).ownerId, null);
    assert.equal((await listPackages('owner', e)).items[0].deliverables[0].ownerId, null);
    assert.equal((await activeMembership(db, 'worker'))!.id, worker);
    assert.deepEqual(
      (await workspaceEvents((await activeMembership(db, 'worker'))!)).map((event) => event.id),
      [other.id]
    );
    await assert.rejects(listDeliveries('worker', e), { status: 404 });
    await assert.rejects(downloadEvidence('worker', e, files[0].id), { status: 404 });
    await assert.rejects(change(9, 'progress', { status: 'PENDING', completed: 0 }), {
      status: 404
    });
    await change(
      11,
      'assign',
      { department: 'Marketing', ownerId: sales, deadline: '2027-06-06' },
      'owner'
    );
    await assert.rejects(downloadEvidence('worker', e, files[0].id), { status: 404 });
    await downloadEvidence('sales', e, files[0].id);
    await changeAssignment('owner', e, 'cancel-package', {
      assignmentId: item.assignmentId,
      revision: 12
    });
    assert.equal((await read('owner')).frozen, true);
    await assert.rejects(change(12, 'approve', {}, 'owner'), { status: 409 });
  });

  database('timestamps the database fills in read back as the same instant', async (db) => {
    // Without this a server outside UTC reads them shifted by its offset.
    const [row] = await db.$queryRaw<{ at: Date }[]>`SELECT CURRENT_TIMESTAMP AS at`;
    assert.ok(Math.abs(row.at.getTime() - Date.now()) < 60_000, row.at.toISOString());
  });

  database(
    'custom packages preserve agreements, enforce inventory and scope fulfillment',
    async (db) => {
      await createOwner(db);
      const { id } = await saveEvent('owner', { name: 'Expo', startDate: null, endDate: null });
      const other = await saveEvent('owner', { name: 'Other', startDate: null, endDate: null });
      const sales = await join(db, 'owner', 'sales', 'STAFF');
      await changeMembership('owner', sales, 0, {
        role: 'STAFF',
        grants: [{ eventId: id, permission: 'SALES' }]
      });
      const created = await saveCompany('owner', { name: 'Exhibitor' }, false);
      if (!created.saved) throw new Error('Missing company');
      const companyId = created.company.id;
      await saveParticipation('owner', id, { companyId, role: 'EXHIBITOR' });
      await saveParticipation('owner', other.id, { companyId, role: 'BOTH' });
      assert.equal((await eventCompanies('sales', id, {}, 'sponsors')).items.length, 0);
      const payment = () => ({
        companyId,
        currency: 'USD',
        amount: '50',
        paidOn: '2027-01-01',
        requestId: randomUUID()
      });
      await assert.rejects(recordSponsorshipPayment('owner', id, payment()), {
        status: 409,
        message: /package/
      });
      assert.equal(
        (await eventCompanies('owner', other.id, {}, 'sponsors')).items[0]?.id,
        companyId
      );
      await assert.rejects(eventCompanies('sales', other.id, {}, 'sponsors'), { status: 404 });
      const fields = {
        name: 'Media',
        currency: 'USD',
        price: '125.125',
        capacity: 2,
        benefits: [{ label: 'VIP', quantity: 3, unit: 'passes' }],
        deliverables: [
          {
            label: 'Posts',
            quantity: 2,
            department: 'Marketing',
            ownerId: sales,
            deadline: '2027-02-01'
          }
        ]
      };
      const edit = (data: unknown) => editPackages('owner', id, 'save-package', data);
      await assert.rejects(editPackages('sales', id, 'save-package', fields), { status: 403 });
      await assert.rejects(listPackages('sales', other.id), { status: 404 });
      await assert.rejects(edit({ ...fields, capacity: 0 }), { status: 400 });
      await edit(fields);
      const catalogue = async () => (await listPackages('sales', id)).items;
      const offer = (await catalogue())[0];
      const version = { packageId: offer.id, revision: 0 };
      const deal = {
        ...version,
        companyId,
        units: 2,
        unitPrice: '100.125',
        requestId: randomUUID()
      };
      await assert.rejects(assignPackage('sales', id, deal), { status: 403 });
      await assert.rejects(assignPackage('owner', other.id, deal), { status: 404 });
      const results = await Promise.allSettled(
        [deal, { ...deal, requestId: randomUUID() }].map((d) => assignPackage('owner', id, d))
      );
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(results.find((r) => r.status === 'rejected')?.reason.status, 409);
      assert.equal((await eventCompanies('sales', id, {}, 'sponsors')).items[0]?.id, companyId);
      const saved = await db.sponsorshipAssignment.findFirstOrThrow();
      await assignPackage('owner', id, { ...deal, requestId: saved.requestId });
      assert.equal((await catalogue())[0].remaining, 0);
      await assert.rejects(edit({ ...fields, ...version, capacity: 1 }), { status: 409 });
      await edit({ ...fields, ...version, name: 'Changed', benefits: [], deliverables: [] });
      await editPackages('owner', id, 'archive-package', {
        ...version,
        revision: 1,
        archived: true
      });
      await assert.rejects(
        assignPackage('owner', id, { ...deal, requestId: randomUUID(), revision: 2 }),
        { status: 409 }
      );
      const read = async () => (await listAssignments('sales', id, companyId)).items[0];
      const row = await read();
      assert.equal(row.name, 'Media');
      assert.equal(row.total, '200.25');
      assert.equal(row.archived, true);
      assert.deepEqual(row.benefits, [{ label: 'VIP', quantity: 6, unit: 'passes' }]);
      assert.equal(row.deliverables[0].quantity, 4);
      const update = {
        assignmentId: row.id,
        revision: 0,
        deliverableId: row.deliverables[0].id,
        completed: 3
      };
      await editPackages('owner', other.id, 'save-package', fields);
      const otherOffer = (await listPackages('owner', other.id)).items[0];
      await assignPackage('owner', other.id, {
        ...deal,
        packageId: otherOffer.id,
        revision: otherOffer.revision,
        requestId: randomUUID()
      });
      const otherAgreement = (await listAssignments('owner', other.id, companyId)).items[0];
      await assert.rejects(
        changeAssignment('sales', id, 'update-delivery', {
          assignmentId: otherAgreement.id,
          revision: otherAgreement.revision,
          deliverableId: otherAgreement.deliverables[0].id,
          completed: 1
        }),
        { status: 404 }
      );
      assert.equal(
        (await listAssignments('owner', other.id, companyId)).items[0].deliverables[0].completed,
        0
      );
      await assert.rejects(
        changeAssignment('sales', id, 'update-delivery', { ...update, completed: 5 }),
        { status: 400 }
      );
      await changeAssignment('sales', id, 'update-delivery', update);
      assert.equal((await read()).deliverables[0].completed, 3);
      await assert.rejects(changeAssignment('sales', id, 'cancel-package', update), {
        status: 403
      });
      await assert.rejects(changeAssignment('owner', id, 'cancel-package', update), {
        status: 409
      });
      await changeAssignment('owner', id, 'cancel-package', { ...update, revision: 1 });
      assert.equal((await catalogue())[0].remaining, 2);
      assert.equal((await eventCompanies('sales', id, {}, 'sponsors')).items.length, 0);
      await assert.rejects(
        changeAssignment('sales', id, 'update-delivery', { ...update, revision: 2 }),
        { status: 409 }
      );
      assert.equal(await db.sponsorshipPayment.count(), 0);
      // Retrying a create with the same requestId does not make a second package.
      const unlimitedOffer = {
        ...fields,
        name: 'Unlimited',
        capacity: null,
        requestId: randomUUID().replaceAll('-', '')
      };
      await edit(unlimitedOffer);
      // The reply was lost, and the name was corrected before sending again.
      await edit({ ...unlimitedOffer, name: 'Open' });
      assert.deepEqual(
        (await catalogue()).map((p) => p.name),
        ['Changed', 'Open']
      );
      await assert.rejects(edit(unlimitedOffer), { status: 409 });
      await assert.rejects(
        edit({
          ...fields,
          benefits: Array.from({ length: 51 }, () => ({ label: 'VIP', quantity: 1, unit: '' }))
        }),
        { status: 400 }
      );
      const snapshot = await listPackages('owner', id);
      const moveRef = (p: (typeof snapshot.items)[number]) => ({
        packageId: p.id,
        revision: p.revision,
        position: p.position
      });
      const move = {
        source: moveRef(snapshot.items[0]),
        target: moveRef(snapshot.items[1]),
        catalogueVersion: snapshot.catalogueVersion
      };
      await editPackages('owner', id, 'reorder-packages', move);
      const moved = await catalogue();
      assert.equal(moved[1].id, snapshot.items[0].id);
      assert.equal(moved[0].remaining, null);
      // Reordering leaves revisions alone, so open forms and proposals stay current.
      assert.deepEqual(
        moved.map((p) => p.revision),
        [snapshot.items[1].revision, snapshot.items[0].revision]
      );
      await assert.rejects(editPackages('owner', id, 'reorder-packages', move), { status: 409 });
      const reverse = await listPackages('owner', id);
      await editPackages('owner', id, 'reorder-packages', {
        source: moveRef(reverse.items[1]),
        target: moveRef(reverse.items[0]),
        catalogueVersion: reverse.catalogueVersion
      });
      await edit({ ...fields, name: 'Third' });
      const beforeMiddleChange = await listPackages('owner', id);
      const spanningMove = {
        source: moveRef(beforeMiddleChange.items[0]),
        target: moveRef(beforeMiddleChange.items[2]),
        catalogueVersion: beforeMiddleChange.catalogueVersion
      };
      const middle = beforeMiddleChange.items[1];
      await edit({
        ...fields,
        capacity: middle.capacity,
        packageId: middle.id,
        revision: middle.revision,
        name: 'Revised'
      });
      await assert.rejects(editPackages('owner', id, 'reorder-packages', spanningMove), {
        status: 409
      });
      assert.deepEqual(
        (await catalogue()).map((p) => p.id),
        beforeMiddleChange.items.map((p) => p.id)
      );
      const unlimited = (await catalogue()).find((p) => p.capacity === null)!;
      const large = {
        ...deal,
        packageId: unlimited.id,
        revision: unlimited.revision,
        units: 999999,
        unitPrice: '999999999999999.999',
        requestId: randomUUID()
      };
      await Promise.all([assignPackage('owner', id, large), assignPackage('owner', id, large)]);
      assert.equal((await read()).total, '999998999999999999000.001');
      assert.equal((await catalogue()).find((p) => p.id === unlimited.id)?.assigned, 999999);
      await assert.rejects(assignPackage('owner', id, { ...large, units: 1 }), { status: 409 });
      // An exhibitor holding a package pays for it.
      const receipt = await recordSponsorshipPayment('owner', id, payment());
      const exhibitorLink = async () => {
        const { events } = await companyProfile('owner', companyId);
        const link = events.find((e) => e.event.id === id)!;
        return [link.role, link.holdsPackage, link.hasPayments];
      };
      assert.deepEqual(await exhibitorLink(), ['EXHIBITOR', true, true]);
      for (const held of (await listAssignments('owner', id, companyId)).items)
        if (!held.cancelledAt)
          await changeAssignment('owner', id, 'cancel-package', {
            assignmentId: held.id,
            revision: held.revision
          });
      assert.deepEqual(await exhibitorLink(), ['EXHIBITOR', false, true]);
      // With the package gone there is nothing new to pay, but the money can still be returned.
      await assert.rejects(recordSponsorshipPayment('owner', id, payment()), { status: 409 });
      await recordSponsorshipPayment('owner', id, { ...payment(), receiptId: receipt.id });
      await assert.rejects(
        saveEvent(
          'owner',
          { name: 'Expo', currency: 'EUR', startDate: null, endDate: null, revision: 0 },
          id
        ),
        { status: 409 }
      );
    }
  );

  database(
    'sponsorship totals are exact by currency with safe receipt retries and concurrent refunds',
    async (db) => {
      await createOwner(db);
      const dubai = await saveEvent('owner', {
        name: 'Dubai',
        currency: 'AED',
        startDate: null,
        endDate: null
      });
      const mumbai = await saveEvent('owner', {
        name: 'Mumbai',
        currency: 'INR',
        startDate: null,
        endDate: null
      });
      const created = await saveCompany('owner', { name: 'FTMO' }, false);
      if (!created.saved) throw new Error('Expected a shared company');
      const companyId = created.company.id;
      await saveParticipation('owner', dubai.id, { companyId, role: 'SPONSOR' });
      await saveParticipation('owner', mumbai.id, { companyId, role: 'BOTH' });
      const body = {
        companyId,
        requestId: randomUUID(),
        paidOn: '2026-12-20',
        currency: 'usd',
        amount: '100.123'
      };
      const [receipt, retry] = await Promise.all([
        recordSponsorshipPayment('owner', dubai.id, body),
        recordSponsorshipPayment('owner', dubai.id, body)
      ]);
      assert.deepEqual(receipt, retry);
      await assert.rejects(
        recordSponsorshipPayment('owner', dubai.id, { ...body, amount: '110' }),
        { status: 409 }
      );
      await recordSponsorshipPayment('owner', dubai.id, {
        ...body,
        requestId: randomUUID(),
        currency: 'AED',
        amount: '800'
      });
      await recordSponsorshipPayment('owner', mumbai.id, {
        ...body,
        requestId: randomUUID(),
        currency: 'INR',
        amount: '30000'
      });
      const refund = () => ({
        ...body,
        requestId: randomUUID(),
        receiptId: receipt.id,
        amount: '60.005',
        paidOn: '2026-12-21'
      });
      await assert.rejects(recordSponsorshipPayment('owner', mumbai.id, refund()), { status: 400 });
      await assert.rejects(
        recordSponsorshipPayment('owner', dubai.id, { ...refund(), currency: 'AED' }),
        { status: 400 }
      );
      const outcomes = await Promise.allSettled([
        recordSponsorshipPayment('owner', dubai.id, refund()),
        recordSponsorshipPayment('owner', dubai.id, refund())
      ]);
      assert.equal(outcomes.filter(({ status }) => status === 'fulfilled').length, 1);
      const refused = outcomes.find(({ status }) => status === 'rejected');
      assert.ok(refused?.status === 'rejected');
      assert.equal(refused.reason.status, 409);
      assert.equal(await db.sponsorshipPayment.count(), 4);
      const scopedReceipts = await sponsorshipReceipts('owner', dubai.id, {
        companyId,
        currency: 'USD'
      });
      assert.deepEqual(
        scopedReceipts.items.map(({ id }) => id),
        [receipt.id]
      );
      assert.deepEqual(
        (await sponsorshipReceipts('owner', mumbai.id, { companyId, currency: 'USD' })).items,
        []
      );
      await assert.rejects(
        sponsorshipReceipts('owner', mumbai.id, { companyId, currency: 'INR', after: receipt.id }),
        { status: 409 }
      );
      assert.deepEqual((await sponsorshipRevenue('owner', companyId)).totals, [
        { currency: 'AED', amount: '800' },
        { currency: 'INR', amount: '30000' },
        { currency: 'USD', amount: '40.118' }
      ]);
      await archiveCompany('owner', companyId, 0, true);
      assert.deepEqual((await sponsorshipRevenue('owner', companyId, undefined, dubai.id)).totals, [
        { currency: 'AED', amount: '800' },
        { currency: 'USD', amount: '40.118' }
      ]);
      assert.deepEqual(await recordSponsorshipPayment('owner', dubai.id, body), receipt);
    }
  );

  database(
    'archived event contacts keep their assignments and invalidate stale roster edits',
    async (db) => {
      await createOwner(db);
      const event = await saveEvent('owner', { name: 'Expo', startDate: null, endDate: null });
      const created = await saveCompany('owner', { name: 'Firm' }, false);
      if (!created.saved) throw new Error('Company not created');
      const companyId = created.company.id;
      const first = await saveContact('owner', { companyId, name: 'First' }, false);
      const second = await saveContact('owner', { companyId, name: 'Second' }, false);
      const initial = await saveParticipation('owner', event.id, { companyId, role: 'SPONSOR' });
      const assigned = await assignEventContacts('owner', event.id, {
        companyId,
        revision: initial.revision,
        contactIds: [first.id]
      });
      await archiveContact('owner', companyId, first.id, first.revision, true);
      await assert.rejects(
        assignEventContacts('owner', event.id, {
          companyId,
          revision: assigned.revision,
          contactIds: [second.id]
        }),
        { status: 409 }
      );
      const archivedLink = await eventCompany('owner', companyId, event.id);
      const changed = await assignEventContacts('owner', event.id, {
        companyId,
        revision: archivedLink.revision,
        contactIds: [second.id]
      });
      await archiveContact('owner', companyId, first.id, first.revision + 1, false);
      await assert.rejects(
        assignEventContacts('owner', event.id, {
          companyId,
          revision: changed.revision,
          contactIds: [second.id]
        }),
        { status: 409 }
      );
      const restored = await eventCompany('owner', companyId, event.id);
      assert.deepEqual(
        restored.contacts.map((contact) => contact.id).toSorted(),
        [first.id, second.id].toSorted()
      );
      const requestId = randomUUID();
      await recordSponsorshipPayment('owner', event.id, {
        companyId,
        requestId,
        currency: 'USD',
        amount: '1.123',
        paidOn: '2026-12-20'
      });
      const rows = await auditPage(db, {
        eventId: event.id,
        action: 'company.sponsorship_recorded'
      });
      assert.equal(rows.rows.length, 1);
      assert.equal(rows.rows[0]?.eventId, event.id);
      assert.equal(rows.rows[0]?.details, null);
    }
  );

  database(
    'structured billing keeps the company country and existing address independent',
    async (db) => {
      await createOwner(db);
      const legacyProfile = {
        name: 'Cross-border sponsor',
        country: 'Czechia',
        billingAddress: '12 Sample Way\nSuite 4'
      };
      const created = await saveCompany('owner', legacyProfile, false);
      if (!created.saved) throw new Error('Expected the company to be created');
      const companyId = created.company.id;
      const before = await companyProfile('owner', companyId);
      assert.equal(before.billingAddress, legacyProfile.billingAddress);
      assert.equal(before.billingPostalCode, null);

      const edited = await saveCompany(
        'owner',
        {
          ...legacyProfile,
          companyId,
          revision: before.revision,
          billingCountry: 'Canada',
          billingCity: 'Toronto',
          billingPostalCode: '  M5V 2T6  '
        },
        true
      );
      if (!edited.saved) throw new Error('Expected structured billing to be saved');
      const profile = await companyProfile('owner', companyId);
      assert.equal(profile.country, 'Czechia');
      assert.equal(profile.billingCountry, 'Canada');
      assert.equal(profile.billingCity, 'Toronto');
      assert.equal(profile.billingPostalCode, 'M5V 2T6');
      assert.equal(profile.billingAddress, legacyProfile.billingAddress);

      const legacyEdit = await saveCompany(
        'owner',
        { ...legacyProfile, companyId, revision: edited.company.revision },
        true
      );
      if (!legacyEdit.saved) throw new Error('Expected the older request to update the profile');
      assert.equal((await companyProfile('owner', companyId)).billingPostalCode, 'M5V 2T6');

      await saveCompany(
        'owner',
        {
          ...legacyProfile,
          companyId,
          revision: legacyEdit.company.revision,
          billingPostalCode: '',
          billingCity: '',
          billingCountry: ''
        },
        true
      );
      const cleared = await companyProfile('owner', companyId);
      assert.equal(cleared.billingAddress, legacyProfile.billingAddress);
      assert.equal(cleared.billingPostalCode, null);
      assert.equal(cleared.billingCity, null);
      assert.equal(cleared.billingCountry, null);
    }
  );

  database(
    'company and contact WhatsApp numbers accept national input with a selected country',
    async (db) => {
      await createOwner(db);
      const created = await saveCompany(
        'owner',
        {
          name: 'Phone test company',
          whatsapp: '09876 543210',
          whatsappCountry: 'in'
        },
        false
      );
      if (!created.saved) throw new Error('Expected the company to be created');
      const companyId = created.company.id;
      assert.equal((await companyProfile('owner', companyId)).whatsapp, '+919876543210');

      const contact = await saveContact(
        'owner',
        {
          companyId,
          name: 'Phone test contact',
          whatsapp: '020 7946 0018',
          whatsappCountry: 'GB'
        },
        false
      );
      assert.equal(contact.whatsapp, '+442079460018');
      const pasted = await saveContact(
        'owner',
        {
          companyId,
          contactId: contact.id,
          name: contact.name,
          revision: contact.revision,
          whatsapp: '+1 (415) 555-2671',
          whatsappCountry: 'GB'
        },
        true
      );
      assert.equal(pasted.whatsapp, '+14155552671');

      assert.throws(
        () =>
          saveContact(
            'owner',
            {
              companyId,
              name: 'Missing country contact',
              whatsapp: '9876543210'
            },
            false
          ),
        { status: 400 }
      );
    }
  );

  database(
    'company creation saves contacts and logo together after duplicate confirmation',
    async (db) => {
      await createOwner(db);
      const sample = await sharp({
        create: { width: 3, height: 3, channels: 3, background: 'blue' }
      })
        .png()
        .toBuffer();
      function form(details: object, image: Uint8Array = sample) {
        const data = new FormData();
        data.set('details', JSON.stringify(details));
        data.set('logo', new Blob([new Uint8Array(image)], { type: 'image/png' }), 'logo.png');
        return data;
      }

      await saveCompany('owner', { name: 'Demo sponsor' }, false);
      const details = {
        name: 'Demo sponsor',
        contacts: [
          {
            name: 'First contact',
            email: 'FIRST@example.test',
            whatsapp: '020 7946 0018',
            whatsappCountry: 'GB'
          },
          { name: 'Second contact' }
        ]
      };
      const duplicate = await createCompanyWithLogo('owner', form(details));
      assert.equal(duplicate.saved, false);
      assert.equal(await db.company.count(), 1);
      assert.equal(await db.companyContact.count(), 0);
      assert.equal(await db.companyLogo.count(), 0);

      await assert.rejects(
        createCompanyWithLogo(
          'owner',
          form({
            name: 'Invalid contact email',
            contacts: [
              details.contacts[0],
              { name: 'Duplicate email', email: 'first@example.test' }
            ]
          })
        ),
        { status: 400 }
      );
      await assert.rejects(
        createCompanyWithLogo(
          'owner',
          form({ ...details, name: 'Invalid logo' }, new Uint8Array([1, 2, 3]))
        ),
        { status: 400 }
      );
      assert.equal(await db.company.count(), 1);
      assert.equal(await db.companyContact.count(), 0);
      assert.equal(await db.companyLogo.count(), 0);

      const saved = await createCompanyWithLogo(
        'owner',
        form({ ...details, allowDuplicate: true })
      );
      if (!saved.saved) throw new Error('Expected duplicate confirmation to save the company');
      const profile = await companyProfile('owner', saved.company.id);
      assert.ok(profile.logoUrl);
      const { items } = await listContacts('owner', saved.company.id);
      assert.deepEqual(
        items.map(({ name }) => name),
        ['First contact', 'Second contact']
      );
      assert.equal(items[0]?.whatsapp, '+442079460018');
      assert.equal(
        (await sharp(await companyLogo('owner', saved.company.id)).metadata()).format,
        'webp'
      );

      const contactsOnly = await saveCompany(
        'owner',
        {
          name: 'Contacts without logo',
          contacts: [{ name: 'Third contact' }]
        },
        false
      );
      if (!contactsOnly.saved) throw new Error('Expected JSON company creation to save');
      assert.equal(
        (await listContacts('owner', contactsOnly.company.id)).items[0]?.name,
        'Third contact'
      );
    }
  );

  database('company pagination rejects a boundary company renamed between pages', async (db) => {
    await createOwner(db);
    await db.company.createMany({
      data: Array.from({ length: 52 }, (_, index) => ({
        organizationId,
        name: 'Company ' + String(index).padStart(2, '0'),
        normalizedName: 'company ' + String(index).padStart(2, '0')
      }))
    });
    const first = await listCompanies('owner', {});
    assert.equal(first.items.length, 50);
    const boundary = first.items.at(-1);
    assert.ok(boundary && first.nextCursor);
    assert.deepEqual(
      (await listCompanies('owner', { after: first.nextCursor })).items.map(({ name }) => name),
      ['Company 50', 'Company 51']
    );
    await saveCompany(
      'owner',
      { companyId: boundary.id, revision: 0, name: 'Renamed company' },
      true
    );
    await assert.rejects(listCompanies('owner', { after: first.nextCursor }), { status: 409 });
  });

  database('revoked and expired invitations cannot be accepted', async (db) => {
    await createOwner(db);
    await createUser(db, 'late');
    const revoked = await invite('owner', 'late');
    const first = await db.invitation.findFirstOrThrow();
    await manageInvitation('owner', first.id, 'revoke');
    await assert.rejects(acceptInvitation('late', revoked), { status: 409 });

    const expired = await invite('owner', 'late');
    await db.invitation.updateMany({
      where: { revokedAt: null },
      data: { expiresAt: new Date(0) }
    });
    await assert.rejects(acceptInvitation('late', expired), { status: 409 });
  });
  database(
    'sales CRM isolates events and keeps deal outcomes, inventory, and payments independent',
    async (db) => {
      await createOwner(db);
      const draft = { name: 'Expo', startDate: null, endDate: null };
      const { id: eventId } = await saveEvent('owner', draft);
      const other = await saveEvent('owner', { ...draft, name: 'Other' });
      await db.event.update({ where: { id: eventId }, data: { timezone: 'Asia/Kolkata' } });
      await createUser(db, 'sales');
      const rep = await db.membership.create({
        data: {
          organizationId,
          userId: 'sales',
          role: 'STAFF',
          grants: { create: { eventId, permission: 'SALES' } }
        }
      });
      const post = (op: string, data: unknown, user = 'sales') =>
        salesOperation(user, eventId, op, data, true);
      const get = async () =>
        (await salesOperation('sales', eventId, 'pipeline', {}, false)) as Pipeline;
      const { stages, reasons, people } = await get();
      assert.equal(stages.length, 8);
      // Owners sell without a grant, alongside staff who have one.
      const owner = await db.membership.findFirstOrThrow({ where: { userId: 'owner' } });
      assert.deepEqual(people.map(({ id }) => id).toSorted(), [owner.id, rep.id].toSorted());
      await assert.rejects(salesOperation('sales', other.id, 'pipeline', {}, false), {
        status: 404
      });
      const prospect = {
        name: 'Prospect',
        website: 'example.org',
        contactName: 'Sam',
        contactEmail: 'sam@example.org',
        role: 'BOTH'
      };
      const { company } = (await post('company', prospect)) as { company: { id: string } };
      const companyId = company.id;
      assert.deepEqual(await post('company', { ...prospect, name: 'Other', website: '' }), {
        duplicates: [company]
      });
      await assert.rejects(post('company', { ...prospect, allowDuplicate: true }), { status: 403 });
      const contact = await db.companyContact.findFirstOrThrow();
      await editPackages('owner', eventId, 'save-package', {
        name: 'Gold',
        currency: 'USD',
        price: '120',
        capacity: 2,
        benefits: [],
        deliverables: []
      });
      const offer = (await listPackages('owner', eventId)).items[0];
      const input = {
        companyId,
        contactId: contact.id,
        name: 'Sponsor',
        currency: 'USD',
        value: '0',
        salespersonId: rep.id,
        expectedClose: '2027-02-01',
        dueLocal: '2027-01-01T10:30',
        proposal: { packageId: offer.id, revision: offer.revision, units: 2, unitPrice: '99.995' },
        requestId: randomUUID()
      };
      const { id } = (await post('save', input)) as { id: string };
      await post('save', input);
      await assert.rejects(post('save', { ...input, name: 'Changed terms' }), { status: 409 });
      assert.equal((await get()).deals.length, 1);
      const deal = (await get()).deals[0];
      assert.equal(deal.dueAt, '2027-01-01T05:00:00.000Z');
      assert.equal(deal.value, '199.99');
      assert.equal(await db.sponsorshipAssignment.count(), 0);
      await assert.rejects(post('move', { id, revision: 0, stageId: stages[7].id }), {
        status: 400
      });
      await post('move', { id, revision: 0, stageId: stages[7].id, reasonId: reasons[0].id });
      assert.equal((await get()).deals[0].dueAt, null);
      await assert.rejects(post('move', { id, revision: 0, stageId: stages[0].id }), {
        status: 409
      });
      await post('move', { id, revision: 1, stageId: stages[0].id });
      await assert.rejects(post('move', { id, revision: 2, stageId: stages[6].id }), {
        status: 403
      });
      assert.equal(await db.sponsorshipPayment.count(), 0);
      assert.equal(await db.sponsorshipAssignment.count(), 0);
      await assert.rejects(post('confirm', { id, revision: 2 }), { status: 403 });
      await Promise.all([1, 2].map(() => post('confirm', { id, revision: 2 }, 'owner')));
      await post('move', { id, revision: 3, stageId: stages[6].id });
      assert.equal(await db.sponsorshipAssignment.count(), 1);
      assert.equal(await db.sponsorshipPayment.count(), 0);
      await recordSponsorshipPayment('owner', eventId, {
        requestId: randomUUID(),
        companyId,
        currency: 'USD',
        amount: '5',
        paidOn: '2027-01-01'
      });
      assert.equal((await get()).deals[0].stageId, stages[6].id);
      const note = { id, requestId: randomUUID(), channel: 'CALL', summary: 'Discussed terms' };
      await post('note', note);
      await post('note', note);
      assert.equal(await db.companyInteraction.count(), 1);
      const form = new FormData();
      form.set('id', id);
      form.set('requestId', randomUUID());
      form.set('file', new File(['bad'], 'fake.pdf'));
      await assert.rejects(post('upload', form), { status: 400 });
      form.set('file', new File(['%PDF-1.3'], 'proposal.pdf'));
      await post('upload', form);
      await post('upload', form);
      const file = await db.salesAttachment.findFirstOrThrow();
      // A reused request ID with other content must not report success.
      await assert.rejects(post('note', { ...note, summary: 'Something else' }), { status: 409 });
      form.set('file', new File(['%PDF-1.4'], 'proposal.pdf'));
      await assert.rejects(post('upload', form), { status: 409 });
      assert.equal(await db.salesAttachment.count(), 1);
      await db.salesAttachment.createMany({
        data: Array.from({ length: 19 }, () => ({
          dealId: id,
          requestId: randomUUID(),
          name: 'filler.pdf',
          mime: 'application/pdf',
          data: new Uint8Array([1])
        }))
      });
      form.set('requestId', randomUUID());
      await assert.rejects(post('upload', form), { status: 400 });
      await db.salesAttachment.deleteMany({ where: { name: 'filler.pdf' } });
      await db.company.update({ where: { id: companyId }, data: { archivedAt: new Date() } });
      await assert.rejects(post('move', { id, revision: 3, stageId: stages[0].id }), {
        status: 409
      });
      await assert.rejects(post('upload', form), { status: 409 });
      assert.deepEqual(await post('company', { ...prospect, name: 'Other', website: '' }), {
        duplicates: [{ ...company, archived: true }]
      });
      await db.company.update({ where: { id: companyId }, data: { archivedAt: null } });
      assert.equal(
        await db.auditEntry.count({
          where: { action: 'company.interaction_logged', targetId: companyId }
        }),
        1
      );
      assert.equal(
        await db.auditEntry.count({ where: { action: 'sales.deal', targetLabel: null } }),
        0
      );
      await assert.rejects(salesOperation('owner', other.id, 'download', { id: file.id }, false), {
        status: 404
      });
      await post('save', {
        ...input,
        requestId: randomUUID(),
        salespersonId: owner.id,
        proposal: null,
        value: '55',
        currency: 'EUR'
      });
      const config = { version: 0, stages: stages.slice(1, 6), reasons, transfers: {} };
      await assert.rejects(post('configure', config), { status: 403 });
      await assert.rejects(post('configure', config, 'owner'), { status: 400 });
      await post('configure', { ...config, transfers: { [stages[0].id]: stages[1].id } }, 'owner');
      assert.equal((await get()).deals[0].stageId, stages[1].id);
      const agreement = await db.sponsorshipAssignment.findFirstOrThrow();
      await changeAssignment('owner', eventId, 'cancel-package', {
        assignmentId: agreement.id,
        revision: agreement.revision
      });
      await assert.rejects(post('confirm', { id, revision: 3 }, 'owner'), { status: 409 });
      await assert.rejects(post('confirm', { id, revision: 4 }, 'owner'), { status: 400 });
      assert.equal(await db.sponsorshipAssignment.count(), 1);
      await post('save', { ...input, id, revision: 4, dueLocal: null });
      await assert.rejects(post('confirm', { id, revision: 3 }, 'owner'), { status: 409 });
      assert.equal(await db.sponsorshipAssignment.count(), 1);
      await post('confirm', { id, revision: 5 }, 'owner');
      assert.equal(await db.sponsorshipAssignment.count(), 2);
      // Losing the deal releases its agreement, which Sales staff may not do.
      const lose = { id, revision: 6, stageId: stages[7].id, reasonId: reasons[0].id };
      const held = () => db.sponsorshipAssignment.count({ where: { cancelledAt: null } });
      await assert.rejects(post('move', lose), { status: 403 });
      assert.equal(await held(), 1);
      await post('move', lose, 'owner');
      assert.equal(await held(), 0);
      assert.equal((await listPackages('owner', eventId)).items[0].remaining, 2);
      await db.eventGrant.updateMany({ where: { eventId }, data: { permission: 'CHECK_IN' } });
      await assert.rejects(get(), { status: 404 });
      const snapshot = (await salesOperation('owner', eventId, 'pipeline', {}, false)) as Pipeline;
      assert.deepEqual(
        snapshot.people.map(({ id }) => id),
        [owner.id]
      );
      assert.equal(snapshot.deals.find((item) => item.id === id)?.salespersonId, rep.id);
    }
  );
  database(
    'sales edits retain archived contacts and reminder instants, and hide unrelated email matches',
    async (db) => {
      await createOwner(db);
      const { id: eventId } = await saveEvent('owner', {
        name: 'Sales',
        startDate: null,
        endDate: null
      });
      const { id: otherId } = await saveEvent('owner', {
        name: 'Other',
        startDate: null,
        endDate: null
      });
      await createUser(db, 'sales');
      await db.membership.create({
        data: {
          organizationId,
          userId: 'sales',
          role: 'STAFF',
          grants: { create: { eventId, permission: 'SALES' } }
        }
      });
      await salesOperation(
        'owner',
        otherId,
        'company',
        {
          name: 'Private Company',
          role: 'EXHIBITOR',
          contactName: 'Private',
          contactEmail: 'private@example.org'
        },
        true
      );
      const result = (await salesOperation(
        'sales',
        eventId,
        'company',
        {
          name: 'Visible Company',
          role: 'EXHIBITOR',
          contactName: 'Visible',
          contactEmail: 'private@example.org'
        },
        true
      )) as { company: { id: string } };
      assert.ok(result.company.id);
      const contact = await db.companyContact.findFirstOrThrow({
        where: { companyId: result.company.id }
      });
      const base = {
        companyId: result.company.id,
        contactId: contact.id,
        name: 'Deal',
        requestId: randomUUID(),
        salespersonId: null,
        expectedClose: null,
        currency: 'USD',
        value: '10',
        proposal: null,
        dueLocal: '2027-06-01T08:30'
      };
      const { id } = (await salesOperation('sales', eventId, 'save', base, true)) as { id: string };
      const reminder = await db.salesFollowUp.findFirstOrThrow({
        where: { dealId: id, endedAt: null }
      });
      await db.companyContact.update({
        where: { id: contact.id },
        data: { archivedAt: new Date() }
      });
      await db.event.update({ where: { id: eventId }, data: { timezone: 'Asia/Kolkata' } });
      const { dueLocal: _dueLocal, ...unchanged } = base;
      await salesOperation(
        'sales',
        eventId,
        'save',
        { ...unchanged, id, revision: 0, name: 'Edited' },
        true
      );
      const saved = await db.salesDeal.findUniqueOrThrow({ where: { id } });
      const retained = await db.salesFollowUp.findFirstOrThrow({
        where: { dealId: id, endedAt: null }
      });
      assert.equal(saved.contactId, contact.id);
      assert.equal(retained.id, reminder.id);
      assert.equal(retained.dueAt.getTime(), reminder.dueAt.getTime());
    }
  );
  database(
    'sales reminders, stage customization, and proposal edits retain historical terms',
    async (db) => {
      await createOwner(db);
      const draft = { name: 'Sales', startDate: null, endDate: null };
      const { id: e } = await saveEvent('owner', draft);
      const { id: other } = await saveEvent('owner', { ...draft, name: 'Another' });
      const post = (op: string, data: unknown, event = e) =>
        salesOperation('owner', event, op, data, true);
      const get = async (event = e) =>
        (await salesOperation('owner', event, 'pipeline', {}, false)) as Pipeline;
      const { company } = (await post('company', { name: 'Example Inc', role: 'EXHIBITOR' })) as {
        company: { id: string };
      };
      const base = {
        companyId: company.id,
        name: 'Exhibitor',
        requestId: randomUUID(),
        contactId: null,
        salespersonId: null,
        expectedClose: null,
        currency: 'USD',
        value: '10',
        proposal: null,
        dueLocal: null
      };
      await assert.rejects(post('save', base, other), { status: 404 });
      await post('link', { companyId: company.id, role: 'SPONSOR' }, other);
      await post('save', base, other);
      await db.event.update({ where: { id: e }, data: { timezone: 'America/New_York' } });
      await assert.rejects(post('save', { ...base, dueLocal: '2027-03-14T02:30' }), {
        status: 400
      });
      const pack = {
        name: 'Silver',
        price: '200',
        currency: 'USD',
        benefits: [],
        deliverables: [],
        capacity: 1
      };
      await editPackages('owner', e, 'save-package', pack);
      const { id: packageId, revision } = (await listPackages('owner', e)).items[0];
      const proposal = { packageId, revision, unitPrice: '180', units: 1 };
      const { id } = (await post('save', { ...base, proposal, dueLocal: '2027-06-01T08:30' })) as {
        id: string;
      };
      await editPackages('owner', e, 'save-package', {
        ...pack,
        packageId,
        revision,
        price: '250'
      });
      await post('save', { ...base, id, revision: 0, proposal, dueLocal: '2027-06-02T09:30' });
      const { deals, stages, reasons } = await get();
      assert.equal(deals[0].dueAt, '2027-06-02T13:30:00.000Z');
      assert.equal(deals[0].proposal?.price, '200');
      await assert.rejects(post('confirm', { id, revision: 1 }), { status: 409 });
      await post('save', { ...base, id, revision: 1, proposal: { ...proposal, revision: 1 } });
      assert.equal(await db.salesFollowUp.count({ where: { endedAt: null } }), 0);
      assert.equal((await get()).deals[0].proposal?.price, '250');
      const config = {
        version: 0,
        stages: [{ name: 'Incoming' }, ...stages.slice(0, 6).toReversed()],
        reasons: [...reasons, { name: 'Other event' }]
      };
      await post('configure', config);
      await assert.rejects(post('configure', config), { status: 409 });
      assert.equal((await get()).stages[0].name, 'Incoming');
      assert.equal((await get(other)).stages[0].name, 'New Lead');
      const races = await Promise.allSettled(
        stages.slice(1, 3).map((s) => post('move', { id, revision: 2, stageId: s.id }))
      );
      assert.equal(races.filter((x) => x.status === 'fulfilled').length, 1);
    }
  );
});
