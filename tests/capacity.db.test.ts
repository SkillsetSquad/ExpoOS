// Runs against a real PostgreSQL database and is skipped without TEST_DATABASE_URL.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/expoos-client';
import { changeRegistration } from '@/features/attendees/registrations';
import { saveAttendee } from '@/features/attendees/records';
import { encryptSmtpPassword } from '@/features/email/data';
import { announceStock } from '@/features/tickets/alerts';
import type { TicketForm } from '@/features/tickets/api';
import { checkout, checkoutLimits } from '@/features/tickets/checkout';
import { ticketDashboard, updateTickets } from '@/features/tickets/dashboard';
import { catalogue } from '@/features/tickets/public';
import { organizationId } from '@/features/workspace/model';
import { withPrisma } from '@/server/db/prisma';
import { startMailFixture, testSmtp, type FixtureMail } from './fixtures/smtp';

const url = process.env.TEST_DATABASE_URL;
const mailbox: FixtureMail[] = [];

function database(name: string, run: (db: PrismaClient) => Promise<void>) {
  test(name, { timeout: 120_000 }, () =>
    withPrisma(url!, async (db) => {
      await db.$transaction(async (tx) => {
        const [target] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
        if (!target?.name.endsWith('_test'))
          throw new Error('These tests may only truncate a database whose name ends in _test.');
        await tx.$executeRaw`TRUNCATE "AuditEntry","InviteGrant","Invitation","EventGrant","Membership","Event","Organization","Verification","RateLimit","User","ApiKey" CASCADE`;
      });
      mailbox.length = 0;
      await run(db);
    })
  );
}

const address = (id: string) => id + '@example.test';

async function setup(db: PrismaClient) {
  await db.user.create({
    data: { id: 'owner', name: 'owner', email: address('owner'), emailVerified: true }
  });
  const { password, ...mail } = testSmtp;
  await db.organization.create({
    data: {
      id: organizationId,
      name: 'Test Expo',
      currency: 'USD',
      timezone: 'UTC',
      email: {
        create: { ...mail, port: 587, passwordEncrypted: encryptSmtpPassword(password) }
      }
    }
  });
  await db.membership.create({ data: { organizationId, userId: 'owner', role: 'OWNER' } });
  return db.event.create({
    data: {
      name: 'Capacity Fair',
      slug: 'capacity-fair',
      organizationId,
      currency: 'USD',
      timezone: 'UTC',
      status: 'PUBLISHED',
      everPublished: true,
      startDate: new Date('2099-01-01'),
      endDate: new Date('2099-01-02')
    }
  });
}

const base: TicketForm = {
  categoryId: null,
  allocationId: null,
  name: 'General',
  description: '',
  colour: '#0b686e',
  pricing: 'FREE',
  price: '0',
  currency: 'USD',
  taxMode: 'NONE',
  taxLabel: '',
  taxRate: '0',
  inventory: 100,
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

async function ticket(eventId: string, changes: Partial<TicketForm> = {}) {
  const saved = await updateTickets('owner', eventId, 'save', {
    ...base,
    ...changes,
    timezone: 'UTC',
    requestId: randomUUID()
  });
  return (saved as { id: string }).id;
}

const limits = (eventId: string, body: object) => updateTickets('owner', eventId, 'capacity', body);

const allocate = async (eventId: string, name: string, capacity: number, extra: object = {}) =>
  (
    (await updateTickets('owner', eventId, 'allocation', {
      name,
      capacity,
      counting: 'PER_DAY',
      ...extra
    })) as { id: string }
  ).id;

const reserve = async (eventId: string, ticketId: string) =>
  (await updateTickets('owner', eventId, 'reserve', {
    ticketId,
    requestId: randomUUID()
  })) as { id: string; status: string; expiresAt: string };

const confirm = (eventId: string, id: string, person: string, extra: object = {}) =>
  updateTickets('owner', eventId, 'confirm-reservation', {
    id,
    firstName: person,
    email: address(person),
    ...extra
  }) as Promise<{ id: string; status: string; code: string }>;

const issue = (eventId: string, ticketId: string, person: string, extra: object = {}) =>
  updateTickets('owner', eventId, 'issue', {
    ticketId,
    firstName: person,
    email: address(person),
    complimentary: false,
    requestId: randomUUID(),
    ...extra
  }) as Promise<{ id: string; code: string }>;

const fulfilled = (results: PromiseSettledResult<unknown>[]) =>
  results.filter((result) => result.status === 'fulfilled').length;
/** A refusal must be a plain conflict: nothing here may fail by losing a race. */
const refusals = (results: PromiseSettledResult<unknown>[]) =>
  results.flatMap((result) =>
    result.status === 'rejected' && result.reason.status !== 409 ? [String(result.reason)] : []
  );

/** Asks for a code and reads it from the email, as the visitor would. */
async function emailedCode(slug: string, form: { requestId: string; email: string }) {
  assert.deepEqual(await checkout(slug, 'confirm', { firstName: 'V', ...form }), {
    status: 'verify'
  });
  const mail = mailbox.findLast((item) => item.to === form.email)!;
  return /\d{8}/.exec(mail.text)![0];
}
const wrong = (code: string) => (code.startsWith('1') ? '2' : '1') + code.slice(1);

/** Mail for a warning is sent without waiting, so give it a moment. */
async function mailed(subject: RegExp) {
  for (let i = 0; i < 200; i++) {
    const found = mailbox.filter((item) => subject.test(item.subject));
    if (found.length) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return [];
}

(url ? describe : describe.skip)('capacity against PostgreSQL', () => {
  let stopMail: () => Promise<void>;
  before(async () => {
    process.env.BETTER_AUTH_SECRET ||= 'test-secret-that-is-at-least-32-characters';
    stopMail = await startMailFixture(mailbox);
  });
  after(async () => {
    await stopMail?.();
  });

  database('fifty buyers at once get exactly the five places there are', async (db) => {
    const event = await setup(db);
    await limits(event.id, { dailyCapacity: 5 });
    const id = await ticket(event.id);
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => reserve(event.id, id))
    );
    assert.equal(fulfilled(results), 5);
    assert.deepEqual(refusals(results), []);
    assert.equal(await db.ticketHold.count(), 5);
  });

  database('staff issuing and buyers reserving at once never oversell', async (db) => {
    const event = await setup(db);
    await limits(event.id, { capacity: 4 });
    const id = await ticket(event.id);
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        i % 2 ? reserve(event.id, id) : issue(event.id, id, 'staff' + i)
      )
    );
    assert.deepEqual(refusals(results), []);
    const taken = (await db.attendeeRegistration.count()) + (await db.ticketHold.count());
    assert.equal(taken, fulfilled(results));
    assert.ok(taken <= 4, String(taken));
  });

  database('a reservation takes a place until it expires or is released', async (db) => {
    const event = await setup(db);
    await limits(event.id, { holdMinutes: 30 });
    const id = await ticket(event.id, { inventory: 1 });
    const requestId = randomUUID();
    const body = { ticketId: id, requestId };
    const first = (await updateTickets('owner', event.id, 'reserve', body)) as { id: string };
    const again = (await updateTickets('owner', event.id, 'reserve', body)) as typeof first;
    assert.equal(again.id, first.id);
    const row = await db.ticketHold.findUniqueOrThrow({ where: { id: first.id } });
    assert.ok(Math.abs(row.expiresAt.getTime() - row.createdAt.getTime() - 30 * 60_000) < 60_000);
    await assert.rejects(reserve(event.id, id), /inventory exhausted/);
    await assert.rejects(issue(event.id, id, 'walkin'), /inventory exhausted/);
    await updateTickets('owner', event.id, 'release-reservation', { id: first.id });
    const second = await reserve(event.id, id);
    await db.ticketHold.update({
      where: { id: second.id },
      data: { expiresAt: new Date(Date.now() - 1000) }
    });
    await assert.rejects(confirm(event.id, second.id, 'late'), /expired/);
    assert.equal(await db.attendee.count(), 0);
    const third = await reserve(event.id, id);
    const done = await confirm(event.id, third.id, 'alex');
    assert.ok(done.code);
    assert.deepEqual(await confirm(event.id, third.id, 'alex'), done);
    await assert.rejects(confirm(event.id, third.id, 'sam'), /already confirmed/);
    await assert.rejects(reserve(event.id, id), /inventory exhausted/);
  });

  database('allocations, days and passes decide who still fits', async (db) => {
    const event = await setup(db);
    await limits(event.id, { dailyCapacity: 4 });
    const sponsors = await allocate(event.id, 'Sponsors', 2);
    await allocate(event.id, 'Reserved', 1);
    const sponsor = await ticket(event.id, { name: 'Sponsor', allocationId: sponsors });
    const dayOne = await ticket(event.id, { name: 'Day one', validThrough: '2099-01-01' });
    const both = await ticket(event.id, { name: 'Both days' });
    await assert.rejects(allocate(event.id, 'Too much', 2), /venue capacity/);
    // One place a day is left outside the allocations.
    await issue(event.id, dayOne, 'one');
    await assert.rejects(issue(event.id, both, 'two'), /set aside/);
    await issue(event.id, sponsor, 'three');
    await issue(event.id, sponsor, 'four');
    await assert.rejects(issue(event.id, sponsor, 'five'), /Sponsors allocation full/);
    await assert.rejects(
      limits(event.id, { days: [{ day: '2099-01-01', capacity: 1 }] }),
      /Jan 1, 2099/
    );
    await limits(event.id, { days: [{ day: '2099-01-02', capacity: 3 }] });
    const { capacity } = await ticketDashboard('owner', event.id);
    assert.deepEqual(
      capacity.days.map((day) => [day.day, day.used, day.capacity]),
      [
        ['2099-01-01', 3, 4],
        ['2099-01-02', 2, 3]
      ]
    );
    assert.deepEqual(
      capacity.allocations.map((row) => [row.name, row.used]),
      [
        ['Sponsors', 2],
        ['Reserved', 0]
      ]
    );
  });

  database('a registration without a ticket counts in the default allocation', async (db) => {
    const event = await setup(db);
    await limits(event.id, { capacity: 2 });
    await allocate(event.id, 'Public', 1, { isDefault: true });
    await allocate(event.id, 'Staff', 1);
    await saveAttendee('owner', { firstName: 'A', email: address('a'), eventId: event.id });
    await assert.rejects(
      saveAttendee('owner', { firstName: 'B', email: address('b'), eventId: event.id }),
      /Public allocation full/
    );
    // Giving a registered person a ticket moves their place rather than taking a second one.
    const general = await ticket(event.id, {
      allocationId: (await db.capacityAllocation.findFirstOrThrow({ where: { name: 'Public' } })).id
    });
    const person = await db.attendee.findFirstOrThrow();
    await updateTickets('owner', event.id, 'issue', {
      ticketId: general,
      attendeeId: person.id,
      complimentary: false,
      requestId: randomUUID()
    });
    assert.equal((await ticketDashboard('owner', event.id)).capacity.allocations[0].used, 1);
  });

  database('cancelling frees the place, or keeps it until staff releases it', async (db) => {
    const event = await setup(db);
    await limits(event.id, { capacity: 1 });
    const id = await ticket(event.id, { inventory: 1, pricing: 'PAID', price: '10' });
    const cancel = async () => {
      const row = await db.attendeeRegistration.findFirstOrThrow({
        where: { cancelledAt: null }
      });
      await changeRegistration('owner', event.id, 'cancel', { registrationId: row.id });
    };
    // Complimentary tickets count like any other.
    await issue(event.id, id, 'guest', { complimentary: true });
    await assert.rejects(issue(event.id, id, 'next', { complimentary: true }), /exhausted/);
    await cancel();
    await issue(event.id, id, 'next', { complimentary: true });
    await limits(event.id, { cancellationPolicy: 'KEEP' });
    await cancel();
    await assert.rejects(issue(event.id, id, 'third', { complimentary: true }), /exhausted/);
    let view = await ticketDashboard('owner', event.id);
    assert.equal(view.capacity.kept, 1);
    assert.equal(view.tickets[0].issued, 0);
    await updateTickets('owner', event.id, 'release-kept', {});
    await issue(event.id, id, 'third', { complimentary: true });
    view = await ticketDashboard('owner', event.id);
    assert.equal(view.capacity.kept, 0);
  });

  database('a paid reservation needs a payment reference or a complimentary mark', async (db) => {
    const event = await setup(db);
    const id = await ticket(event.id, { pricing: 'PAID', price: '25' });
    const hold = await reserve(event.id, id);
    await assert.rejects(confirm(event.id, hold.id, 'payer'), { status: 400 });
    await confirm(event.id, hold.id, 'payer', { paymentReference: 'pay_123' });
    const issued = await db.ticketIssuance.findFirstOrThrow();
    assert.equal(issued.paymentReference, 'pay_123');
    assert.equal(issued.complimentary, false);
    const approval = await ticket(event.id, { name: 'Vetted', approvalRequired: true });
    await assert.rejects(reserve(event.id, approval), /approval/);
  });

  database('a visitor registers, gets the code by email and nothing else', async (db) => {
    const event = await setup(db);
    const id = await ticket(event.id, { inventory: 2 });
    const requestId = randomUUID();
    const hold = () => checkout(event.slug, 'hold', { ticketId: id, requestId });
    // Off until the organizer turns it on.
    await assert.rejects(hold(), { status: 404 });
    assert.equal((await catalogue(event.slug))!.items[0].checkout, false);
    await limits(event.id, { publicCheckout: true });
    assert.equal((await catalogue(event.slug))!.items[0].checkout, true);
    const held = (await hold()) as { expiresIn: number };
    assert.ok(held.expiresIn > 590 && held.expiresIn <= 600);
    const form = { requestId, firstName: '<Visit example.com>', email: address('visitor') };
    // Nobody is registered until the code sent to the address comes back.
    const first = await emailedCode(event.slug, form);
    assert.equal(await db.attendee.count(), 0);
    await assert.rejects(
      checkout(event.slug, 'confirm', { ...form, code: wrong(first) }),
      /not right/
    );
    await assert.rejects(
      checkout(event.slug, 'confirm', { ...form, email: address('thief'), code: first }),
      /not right/
    );
    assert.equal(await db.attendee.count(), 0);
    const done = { ...form, code: first };
    assert.deepEqual(await checkout(event.slug, 'confirm', done), { status: 'sent' });
    const ticketCode = (await db.ticketIssuance.findFirstOrThrow()).code!;
    const mail = mailbox.filter((item) => item.to === address('visitor'));
    assert.ok(mail[1].text.includes(ticketCode));
    assert.ok(mail.every((item) => !item.text.includes('Visit example')));
    // A retry sends the ticket again.
    await checkout(event.slug, 'confirm', done);
    await assert.rejects(checkout(event.slug, 'confirm', form), /already used/);
    // The same address again gets the ticket it has, and the same answers.
    const other = { ...form, requestId: randomUUID() };
    await checkout(event.slug, 'hold', { ticketId: id, requestId: other.requestId });
    const second = await emailedCode(event.slug, other);
    assert.deepEqual(await checkout(event.slug, 'confirm', { ...other, code: second }), {
      status: 'sent'
    });
    assert.equal(await db.ticketIssuance.count(), 1);
    assert.equal(mailbox.filter((item) => item.text.includes(ticketCode)).length, 3);
    // Its hold no longer takes a place.
    assert.equal((await ticketDashboard('owner', event.id)).capacity.held, 0);
    const released = randomUUID();
    await checkout(event.slug, 'hold', { ticketId: id, requestId: released });
    await checkout(event.slug, 'release', { requestId: released });
    await assert.rejects(
      checkout(event.slug, 'confirm', { ...form, requestId: released, email: address('new') }),
      /expired/
    );
    // Guessing is cut off.
    const guess = { ...form, requestId: randomUUID(), code: '00000000' };
    const guesses = await Promise.allSettled(
      Array.from({ length: 12 }, () => checkout(event.slug, 'confirm', guess))
    );
    assert.ok(guesses.some((g) => g.status === 'rejected' && g.reason.status === 429));
  });

  database('visitors cannot reach paid or staff tickets, or hoard places', async (db) => {
    const event = await setup(db);
    await limits(event.id, { publicCheckout: true });
    const open = await ticket(event.id);
    const closed = [
      await ticket(event.id, { name: 'Paid', pricing: 'PAID', price: '5' }),
      await ticket(event.id, { name: 'Internal', visibility: 'INTERNAL' }),
      await ticket(event.id, { name: 'Hidden', visibility: 'HIDDEN' }),
      await ticket(event.id, { name: 'Vetted', approvalRequired: true })
    ];
    for (const ticketId of closed)
      await assert.rejects(
        checkout(event.slug, 'hold', { ticketId, requestId: randomUUID() }),
        /not open/
      );
    const from = new Request('http://localhost', { headers: { 'x-real-ip': '203.0.113.5' } });
    const take = () =>
      checkout(event.slug, 'hold', { ticketId: open, requestId: randomUUID() }, from, {
        ...checkoutLimits,
        holds: 2
      });
    await take();
    await take();
    await assert.rejects(take(), { status: 429 });
  });

  database('the team is warned once about low and sold-out stock', async (db) => {
    const event = await setup(db);
    await limits(event.id, { capacity: 10, lowStockPercent: 20 });
    const id = await ticket(event.id, { inventory: 2 });
    await reserve(event.id, id);
    assert.deepEqual(await announceStock(event.id), []);
    await db.ticketHold.deleteMany();
    await issue(event.id, id, 'one');
    await issue(event.id, id, 'two');
    assert.ok((await mailed(/^Sold out: Capacity Fair/)).length);
    assert.deepEqual(await announceStock(event.id), []);
    assert.equal(await db.stockAlert.count(), 1);
    // Back to one left is low again, and selling out after that warns once more.
    const row = await db.ticketIssuance.findFirstOrThrow();
    await updateTickets('owner', event.id, 'void', { id: row.id });
    assert.equal((await db.stockAlert.findFirstOrThrow()).level, 'LOW');
    mailbox.length = 0;
    await issue(event.id, id, 'three');
    assert.ok((await mailed(/^Sold out: Capacity Fair/)).length);
  });
});
