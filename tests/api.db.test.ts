// Calls every endpoint through the real router. Skipped without TEST_DATABASE_URL.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/expoos-client';
import { createApiKey, revokeApiKey } from '@/features/api/keys';
import type { Operation } from '@/features/api/define';
import { keyedGroups, matchRoutes } from '@/features/api/registry';
import { handleApi } from '@/features/api/router';
import { allScopes, requestsPerMinute } from '@/features/api/scopes';
import { appOrigin } from '@/features/auth/config';
import { changeMembership } from '@/features/workspace/members';
import { organizationId } from '@/features/workspace/model';
import { withPrisma } from '@/server/db/prisma';

const url = process.env.TEST_DATABASE_URL;
process.env.BETTER_AUTH_SECRET ||= 'test-secret-that-is-at-least-32-characters';

function database(name: string, run: (db: PrismaClient) => Promise<void>) {
  test(name, { timeout: 60_000 }, () =>
    withPrisma(url!, async (db) => {
      await db.$transaction(async (tx) => {
        const [target] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
        if (!target?.name.endsWith('_test'))
          throw new Error('These tests may only truncate a database whose name ends in _test.');
        await tx.$executeRaw`TRUNCATE "AuditEntry","InviteGrant","Invitation","EventGrant","Membership","Event","Organization","Verification","RateLimit","User","ApiKey" CASCADE`;
      });
      await run(db);
    })
  );
}

async function createMember(db: PrismaClient, id: string, role: 'OWNER' | 'ADMIN' | 'STAFF') {
  await db.user.create({
    data: { id, name: id, email: id + '@example.test', emailVerified: true }
  });
  await db.organization.upsert({
    where: { id: organizationId },
    create: { id: organizationId, name: 'Test Expo', currency: 'USD', timezone: 'UTC' },
    update: {}
  });
  return db.membership.create({ data: { organizationId, userId: id, role } });
}

const makeKey = (userId = 'owner', extra: object = {}) =>
  createApiKey(userId, { name: 'Test', allEvents: true, scopes: allScopes, ...extra });

type Options = {
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: object | FormData;
};

function send(key: string | null, method: string, path: string, body?: object | FormData) {
  const json = body && !(body instanceof FormData);
  return handleApi(
    new Request(appOrigin + '/api/v1' + path, {
      method,
      headers: {
        ...(key ? { authorization: 'Bearer ' + key } : {}),
        ...(json ? { 'content-type': 'application/json' } : {})
      },
      body: json ? JSON.stringify(body) : body
    })
  );
}

/** Differences in keys between the documented example and a real response. */
function drift(documented: unknown, actual: unknown, at: string): string[] {
  if (documented === null || actual === null) return [];
  if (Array.isArray(documented))
    return Array.isArray(actual) && actual.length && documented.length
      ? drift(documented[0], actual[0], at + '[]')
      : [];
  if (typeof documented !== 'object')
    return typeof documented === typeof actual ? [] : [at + ' is a ' + typeof actual];
  const wanted = Object.keys(documented);
  if (!wanted.length) return [];
  const got = Object.keys(actual as object);
  return [
    ...wanted.filter((key) => !got.includes(key)).map((key) => at + '.' + key + ' is missing'),
    ...got.filter((key) => !wanted.includes(key)).map((key) => at + '.' + key + ' is undocumented'),
    ...wanted
      .filter((key) => got.includes(key))
      .flatMap((key) =>
        drift(
          (documented as Record<string, unknown>)[key],
          (actual as Record<string, unknown>)[key],
          at + '.' + key
        )
      )
  ];
}

const row = (item: { id: string; revision: number; position: number }) => ({
  packageId: item.id,
  revision: item.revision,
  position: item.position
});
const csv = () =>
  new File(['firstName,email\nKim,kim@example.test'], 'people.csv', { type: 'text/csv' });
const uuid = () => randomUUID();

async function png() {
  const data = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#c2185b' } })
    .png()
    .toBuffer();
  return new File([new Uint8Array(data)], 'image.png', { type: 'image/png' });
}

const pdf = () => new File(['%PDF-1.4 test'], 'proof.pdf', { type: 'application/pdf' });

function form(fields: Record<string, string | File>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

(url ? describe : describe.skip)('API against PostgreSQL', () => {
  database('every documented endpoint works and answers in the documented shape', async (db) => {
    await createMember(db, 'owner', 'OWNER');
    const staff = (await createMember(db, 'staff', 'STAFF')).id;
    const { key } = await makeKey();
    const called = new Set<Operation>();
    const differences: string[] = [];

    // oxlint-disable-next-line typescript/no-explicit-any -- response bodies differ per endpoint
    async function call(id: string, options: Options = {}): Promise<any> {
      const [groupId, operationId] = id.split('/');
      const operation = keyedGroups
        .find((group) => group.id === groupId)
        ?.operations.find((item) => item.id === operationId);
      assert.ok(operation, id);
      const path = operation.path.replaceAll(
        /\{(\w+)\}/g,
        (_, name) => options.params![name as string]!
      );
      const query = options.query ? '?' + new URLSearchParams(options.query) : '';
      const response = await send(key, operation.method, path + query, options.body);
      const json = response.headers.get('content-type')?.startsWith('application/json');
      const result = json ? await response.json() : await response.arrayBuffer();
      assert.equal(response.status, operation.status ?? 200, id + ' ' + JSON.stringify(result));
      called.add(operation);
      if (typeof operation.response === 'object') {
        differences.push(...drift(operation.response, result, id));
      } else assert.ok(!json && (result as ArrayBuffer).byteLength > 0, id);
      return result;
    }

    await call('api-key/get-key');
    await call('organization/get-organization');
    await call('organization/update-organization', { body: { timezone: 'Asia/Dubai' } });

    const created = await call('events/create-event', {
      body: {
        name: 'Expo',
        startDate: '2027-03-12',
        endDate: '2027-03-13',
        city: 'Dubai',
        revenueTarget: '100',
        expenseBudget: '50'
      }
    });
    const eventId: string = created.id;
    await call('events/list-events');
    await call('events/get-event', { params: { eventId } });
    let event = await call('events/update-event', {
      params: { eventId },
      body: { revision: created.revision, venue: 'Hall 4', status: 'PUBLISHED' }
    });
    assert.equal(event.city, 'Dubai');
    assert.equal(event.revenueTarget, '100');
    const logo = { eventId, kind: 'logo' };
    const uploaded = await call('events/upload-event-image', {
      params: logo,
      body: form({ file: await png(), revision: String(event.revision) })
    });
    await call('events/get-event-image', { params: logo });
    await call('events/delete-event-image', {
      params: logo,
      query: { revision: String(uploaded.revision) }
    });

    const invited = await call('team/create-invitation', {
      body: { email: 'New@example.test', grants: [{ eventId, permission: 'SALES' }] }
    });
    await call('team/list-invitations');
    await call('team/resend-invitation', { params: { invitationId: invited.id } });
    await call('team/revoke-invitation', { params: { invitationId: invited.id } });
    await call('team/list-members');
    await call('team/update-member', {
      params: { memberId: staff },
      body: { revision: 0, grants: [{ eventId, permission: 'SALES' }] }
    });

    const company = await call('companies/create-company', {
      body: {
        name: 'Acme',
        website: 'acme.example',
        contacts: [{ name: 'Sam', email: 'sam@acme.example' }]
      }
    });
    const companyId: string = company.id;
    const own = { companyId };
    await call('companies/list-companies', { query: { q: 'acme' } });
    const updated = await call('companies/update-company', {
      params: own,
      body: { revision: company.revision, industry: 'Trading' }
    });
    assert.equal(updated.website, 'https://acme.example/');
    let logoState = await call('companies/upload-company-logo', {
      params: own,
      body: form({ file: await png(), revision: String(updated.revision) })
    });
    await call('companies/get-company-logo', { params: own });
    logoState = await call('companies/delete-company-logo', {
      params: own,
      query: { revision: String(logoState.revision) }
    });
    await call('companies/upload-company-logo', {
      params: own,
      body: form({ file: await png(), revision: String(logoState.revision) })
    });
    const contact = await call('companies/create-contact', {
      params: own,
      body: { name: 'Ana', title: 'Lead' }
    });
    const contactPath = { companyId, contactId: contact.id };
    await call('companies/list-contacts', { params: own });
    const renamed = await call('companies/update-contact', {
      params: contactPath,
      body: { revision: 0, email: 'ana@acme.example' }
    });
    assert.equal(renamed.title, 'Lead');
    const gone = await call('companies/archive-contact', {
      params: contactPath,
      body: { revision: renamed.revision }
    });
    await call('companies/restore-contact', {
      params: contactPath,
      body: { revision: gone.revision }
    });
    await call('companies/log-company-interaction', {
      params: own,
      body: { channel: 'CALL', summary: 'Hello', contactId: contact.id }
    });
    await call('companies/list-company-interactions', { params: own });
    let current = await call('companies/get-company', { params: own });
    const archived = await call('companies/archive-company', {
      params: own,
      body: { revision: current.revision }
    });
    await call('companies/restore-company', { params: own, body: { revision: archived.revision } });

    const inEvent = { eventId, companyId };
    await call('event-companies/link-company', { params: inEvent, body: { role: 'SPONSOR' } });
    await call('event-companies/create-event-company', {
      params: { eventId },
      body: { name: 'Nova', role: 'EXHIBITOR', contactName: 'Nia' }
    });
    await call('event-companies/list-event-companies', { params: { eventId } });
    await call('event-companies/search-directory', {
      params: { eventId },
      query: { q: 'acme' }
    });
    const link = await call('event-companies/get-event-company', { params: inEvent });
    await call('event-companies/set-event-contacts', {
      params: inEvent,
      body: { revision: link.revision, contactIds: [contact.id] }
    });
    await call('event-companies/get-event-company', { params: inEvent });
    await call('event-companies/log-event-interaction', {
      params: inEvent,
      body: { channel: 'EMAIL', summary: 'Layout' }
    });
    await call('event-companies/list-event-interactions', { params: inEvent });
    await call('event-companies/get-event-company-logo', { params: inEvent });

    const deliverable = {
      label: 'Banner',
      quantity: 2,
      unit: 'banners',
      department: 'Design',
      ownerId: staff,
      deadlineOffsetDays: -7
    };
    const first = await call('packages/create-package', {
      params: { eventId },
      body: {
        name: 'Gold',
        price: '15000',
        capacity: 4,
        benefits: [{ label: 'Passes', quantity: 5, unit: 'passes' }],
        deliverables: [deliverable]
      }
    });
    const second = await call('packages/create-package', {
      params: { eventId },
      body: { name: 'Silver', price: '5000' }
    });
    const pkg = { eventId, packageId: first.id };
    const repriced = await call('packages/update-package', {
      params: pkg,
      body: { revision: first.revision, price: '16000' }
    });
    assert.equal(repriced.deliverables.length, 1);
    const off = await call('packages/archive-package', {
      params: pkg,
      body: { revision: repriced.revision }
    });
    const offered = await call('packages/restore-package', {
      params: pkg,
      body: { revision: off.revision }
    });
    const catalogue = await call('packages/list-packages', { params: { eventId } });
    await call('packages/reorder-packages', {
      params: { eventId },
      body: {
        source: row(catalogue.items[0]),
        target: row(catalogue.items[1]),
        catalogueVersion: catalogue.catalogueVersion
      }
    });
    assert.ok(second.id);

    const terms = {
      packageId: first.id,
      revision: offered.revision,
      units: 1,
      unitPrice: '14000'
    };
    const agreement = await call('agreements/create-agreement', {
      params: inEvent,
      body: { ...terms, requestId: uuid() }
    });
    await call('agreements/list-agreements', { params: inEvent });
    await call('agreements/record-payment', {
      params: inEvent,
      body: { requestId: uuid(), currency: 'USD', amount: '7500', paidOn: '2027-01-15' }
    });
    await call('agreements/list-payments', { params: inEvent });
    await call('agreements/list-company-payments', { params: own });

    const board = await call('deliverables/list-deliverables', { params: { eventId } });
    const item = { eventId, deliverableId: board.items[0].id };
    let revision: number = board.items[0].revision;
    const act = async (operation: string, body: object = {}) => {
      await call('deliverables/' + operation, { params: item, body: { revision, ...body } });
      revision++;
    };
    await act('assign-deliverable', {
      department: 'Design',
      ownerId: staff,
      deadline: '2027-03-01'
    });
    await act('update-progress', { completed: 2, status: 'COMPLETED' });
    await call('deliverables/upload-evidence', {
      params: item,
      body: form({ file: pdf(), requestId: uuid(), revision: String(revision) })
    });
    revision++;
    await act('submit-deliverable');
    await act('request-changes', { note: 'Use the new logo.' });
    await act('update-progress', { completed: 2, status: 'COMPLETED' });
    await act('submit-deliverable');
    await act('approve-deliverable');
    const done = await call('deliverables/list-deliverables', { params: { eventId } });
    await call('deliverables/download-evidence', {
      params: { eventId, fileId: done.items[0].attachments[0].id }
    });

    const pipeline = await call('sales/get-pipeline', { params: { eventId } });
    const open = pipeline.stages.filter((stage: { outcome: string }) => stage.outcome === 'OPEN');
    await call('sales/update-pipeline', {
      params: { eventId },
      body: {
        version: pipeline.version,
        stages: open.map(({ id, name }: { id: string; name: string }) => ({ id, name })),
        reasons: pipeline.reasons
      }
    });
    const deal = await call('sales/create-deal', {
      params: { eventId },
      body: {
        name: 'Acme deal',
        companyId,
        contactId: contact.id,
        salespersonId: staff,
        dueLocal: '2027-02-01T10:00',
        proposal: terms,
        requestId: uuid()
      }
    });
    const dealPath = { eventId, dealId: deal.id };
    await call('sales/add-deal-note', {
      params: dealPath,
      body: { channel: 'CALL', summary: 'Keen', requestId: uuid() }
    });
    await call('sales/upload-deal-file', {
      params: dealPath,
      body: form({ file: pdf(), requestId: uuid() })
    });
    const history = await call('sales/get-deal', { params: dealPath });
    await call('sales/download-deal-file', {
      params: { eventId, fileId: history.attachments[0].id }
    });
    await call('sales/list-deals', { params: { eventId }, query: { companyId } });
    const edited = await call('sales/update-deal', {
      params: dealPath,
      body: { revision: history.revision, name: 'Acme Gold' }
    });
    assert.equal(edited.proposal.packageId, first.id);
    assert.equal(edited.salespersonId, staff);
    const moved = await call('sales/move-deal', {
      params: dealPath,
      body: { revision: edited.revision, stageId: open[1].id }
    });
    const confirmed = await call('sales/confirm-deal', {
      params: dealPath,
      body: { revision: moved.revision }
    });
    const won = pipeline.stages.find((stage: { outcome: string }) => stage.outcome === 'WON');
    await call('sales/move-deal', {
      params: dealPath,
      body: { revision: confirmed.revision, stageId: won.id }
    });

    const lee = await call('attendees/create-attendee', {
      body: { firstName: 'Lee', email: 'lee@example.test', phone: '+971501234567' }
    });
    const attendee = { attendeeId: lee.id };
    await call('attendees/list-attendees', { query: { q: 'lee' } });
    const titled = await call('attendees/update-attendee', {
      params: attendee,
      body: { revision: lee.revision, jobTitle: 'Trader' }
    });
    assert.equal(titled.phone, '+971501234567');
    const pictured = await call('attendees/upload-attendee-photo', {
      params: attendee,
      body: form({ photo: await png(), revision: String(titled.revision) })
    });
    await call('attendees/get-attendee-photo', { params: attendee });
    const bare = await call('attendees/delete-attendee-photo', {
      params: attendee,
      query: { revision: String(pictured.revision) }
    });
    await call('attendees/add-attendee-note', { params: attendee, body: { text: 'Speaker' } });
    const twin = await call('attendees/create-attendee', {
      body: { firstName: 'Twin', email: 'twin@example.test' }
    });
    await call('attendees/merge-attendees', {
      body: {
        keepId: lee.id,
        keepRevision: bare.revision,
        dropId: twin.id,
        dropRevision: twin.revision,
        fromRight: []
      }
    });
    const preview = await call('attendees/preview-import', { body: form({ file: csv() }) });
    await call('attendees/import-attendees', {
      body: form({ file: csv(), token: preview.token })
    });
    await call('attendees/export-attendees');

    const registration = await call('registrations/create-registration', {
      params: { eventId },
      body: { firstName: 'Lee', email: 'lee@example.test', source: 'Website' }
    });
    await call('registrations/list-registrations', { params: { eventId } });
    await call('attendees/get-attendee', { params: attendee });
    await call('registrations/cancel-registration', {
      params: { eventId, registrationId: registration.id }
    });

    await call('agreements/create-agreement', {
      params: inEvent,
      body: { ...terms, requestId: uuid() }
    }).then((extra) =>
      call('agreements/cancel-agreement', {
        params: { eventId, agreementId: extra.id },
        body: { revision: 0 }
      })
    );
    assert.ok(agreement.id);
    await call('team/remove-member', { params: { memberId: staff }, query: { revision: '1' } });
    const activity = await call('activity/list-activity');
    assert.ok(
      activity.items.some((entry: { actorName: string }) => entry.actorName === 'API key · Test')
    );

    assert.deepEqual(differences, [], 'The documented examples no longer match');
    const missed = keyedGroups.flatMap((group) =>
      group.operations
        .filter((operation) => !called.has(operation))
        .map((operation) => group.id + '/' + operation.id)
    );
    assert.deepEqual(missed, [], 'Add new endpoints to this walkthrough');
  });

  database('a key only reaches what it was given', async (db) => {
    const owner = await createMember(db, 'owner', 'OWNER');
    const { key: all } = await makeKey();
    const post = async (path: string, body: object, key = all) => {
      const response = await send(key, 'POST', path, body);
      return { status: response.status, body: await response.json() };
    };
    const dates = { startDate: '2027-03-01', endDate: '2027-03-02' };
    const a = (await post('/events', { name: 'A', ...dates })).body.id;
    const b = (await post('/events', { name: 'B', ...dates })).body.id;
    await post('/attendees', {
      firstName: 'Lee',
      email: 'lee@example.test',
      phone: '+971501234567',
      company: 'Secret Co'
    });
    const { key: one } = await makeKey('owner', {
      allEvents: false,
      eventIds: [a],
      scopes: ['events:write', 'companies:write', 'attendees:write', 'organization:write']
    });
    const status = async (method: string, path: string, body?: object, key = one) =>
      (await send(key, method, path, body)).status;

    const events = await (await send(one, 'GET', '/events')).json();
    assert.deepEqual(
      events.items.map((event: { id: string }) => event.id),
      [a]
    );
    assert.equal(await status('GET', '/events/' + a), 200);
    assert.equal(await status('GET', '/events/' + b), 404);
    assert.equal(await status('PATCH', '/events/' + b, { revision: 0 }), 404);
    for (const path of ['/companies', '/attendees', '/attendees/export'])
      assert.equal(await status('GET', path), 403, path);
    assert.equal(await status('POST', '/events', { name: 'C' }), 403);
    assert.equal(await status('PATCH', '/organization', { name: 'Mine' }), 403);
    // A permission the key was never given.
    assert.equal(await status('GET', '/events/' + a + '/deals'), 403);

    // A known person can register, without the key learning anything about them.
    const person = await db.attendee.findFirstOrThrow();
    assert.equal(
      await status('POST', '/events/' + a + '/registrations', { attendeeId: person.id }),
      403
    );
    assert.equal(
      await status('POST', '/events/' + a + '/registrations', {
        firstName: 'L',
        email: 'LEE@example.test'
      }),
      201
    );
    assert.equal(await db.attendee.count(), 1);
    const roster = await (await send(one, 'GET', '/events/' + a + '/registrations')).text();
    assert.ok(!roster.includes('Secret Co') && !roster.includes('971501234567'));
    assert.ok(!roster.includes(person.id));

    // Companies in the shared directory stay out of reach.
    const ours = await post('/events/' + a + '/companies', { name: 'Ours', role: 'SPONSOR' }, one);
    assert.equal(ours.status, 201);
    const theirs = await post('/events/' + b + '/companies', {
      name: 'Hidden Rival',
      role: 'SPONSOR',
      contactName: 'Hidden Contact',
      contactEmail: 'hidden@rival.example'
    });
    const rival = theirs.body.company.id;
    assert.equal(await status('GET', '/events/' + a + '/company-search'), 403);
    assert.equal(
      await status('PUT', '/events/' + a + '/companies/' + rival, { role: 'BOTH' }),
      404
    );
    const ownRole = '/events/' + a + '/companies/' + ours.body.company.id;
    assert.equal(await status('PUT', ownRole, { role: 'BOTH', revision: 0 }), 200);
    const outsider = await db.companyContact.findFirstOrThrow({ where: { companyId: rival } });
    assert.equal(
      await status('PUT', ownRole + '/contacts', { revision: 1, contactIds: [outsider.id] }),
      403
    );
    for (const path of ['', '/interactions', '/logo'])
      assert.equal(await status('GET', '/events/' + a + '/companies/' + rival + path), 404, path);
    const duplicate = await post(
      '/events/' + a + '/companies',
      { name: 'Anything', role: 'SPONSOR', contactName: 'X', contactEmail: 'hidden@rival.example' },
      one
    );
    assert.equal(duplicate.status, 409);
    assert.ok(!JSON.stringify(duplicate.body).includes('Hidden'));
    assert.ok(!JSON.stringify(duplicate.body).includes(rival));

    // A profile named by another event is not echoed back, or searchable.
    await post('/events/' + b + '/registrations', {
      firstName: 'Hiddenfirst',
      lastName: 'Hiddenlast',
      email: 'known@example.test'
    });
    await post(
      '/events/' + a + '/registrations',
      { firstName: 'Form', email: 'known@example.test' },
      one
    );
    const find = async (q: string) =>
      (await (await send(one, 'GET', '/events/' + a + '/registrations?q=' + q)).json()).total;
    assert.equal(await find('Form'), 1);
    assert.equal(await find('Hiddenlast'), 0);
    const listed = await (await send(one, 'GET', '/events/' + a + '/registrations')).text();
    assert.ok(!listed.includes('Hidden'));

    // A registration made with the full profile still shows the event key only the basics.
    const known = await db.attendee.findFirstOrThrow({ where: { emailKey: 'known@example.test' } });
    await db.attendee.update({
      where: { id: known.id },
      data: { phone: '+971509999999', jobTitle: 'Private title' }
    });
    const full0 = await db.attendee.create({
      data: {
        organizationId: 1,
        firstName: 'Full',
        email: 'full@example.test',
        emailKey: 'full@example.test',
        phone: '+971508888888',
        jobTitle: 'Private title',
        source: 'Manual',
        tags: ['Private tag'],
        socials: []
      }
    });
    await post('/events/' + a + '/registrations', { attendeeId: full0.id, attendeeRevision: 0 });
    const basics = await (await send(one, 'GET', '/events/' + a + '/registrations')).text();
    assert.ok(basics.includes('full@example.test'));
    assert.ok(!basics.includes('971508888888') && !basics.includes('Private'));

    // Records of another event are not found through the key's own event.
    const json = async (path: string) => (await send(all, 'GET', path)).json();
    const rivalAt = '/events/' + b + '/companies/' + rival;
    const pack = (
      await post('/events/' + b + '/packages', {
        name: 'Hidden package',
        price: '100',
        capacity: 5,
        deliverables: [
          {
            label: 'Hidden banner',
            quantity: 1,
            unit: 'banner',
            department: 'Design',
            ownerId: owner.id,
            deadlineOffsetDays: -7
          }
        ]
      })
    ).body;
    const terms = { packageId: pack.id, revision: pack.revision, units: 1, unitPrice: '100' };
    const agreed = await post(rivalAt + '/agreements', { ...terms, requestId: uuid() });
    assert.equal(agreed.status, 201, JSON.stringify(agreed.body));
    const owed = (await json('/events/' + b + '/deliverables')).items[0];
    const opened = await post('/events/' + b + '/deals', {
      name: 'Hidden deal',
      companyId: rival,
      requestId: uuid()
    });
    const dealAt = '/events/' + b + '/deals/' + opened.body.id;
    await send(all, 'POST', dealAt + '/files', form({ file: pdf(), requestId: uuid() }));
    const fileId = (await json(dealAt)).attachments[0].id;
    const proof = '/events/' + b + '/deliverables/' + owed.id + '/files';
    await send(
      all,
      'POST',
      proof,
      form({ file: pdf(), requestId: uuid(), revision: String(owed.revision) })
    );
    const evidence = (await json('/events/' + b + '/deliverables')).items[0].attachments[0].id;
    const seat = (await json('/events/' + b + '/registrations')).items[0].id;

    const { key: full } = await makeKey('owner', {
      allEvents: false,
      eventIds: [a],
      scopes: ['companies', 'sponsorship', 'sales', 'deliverables', 'attendees'].map(
        (resource) => resource + ':write'
      )
    });
    const mine = '/events/' + a;
    const company = mine + '/companies/' + rival;
    const deal = mine + '/deals/' + opened.body.id;
    const work = mine + '/deliverables/' + owed.id;
    const rev = { revision: 0 };
    const money = { requestId: uuid(), currency: 'USD', amount: '1', paidOn: '2027-01-15' };
    const probes: [string, string, (object | FormData)?][] = [
      ['PATCH', mine + '/packages/' + pack.id, rev],
      ['POST', mine + '/packages/' + pack.id + '/archive', rev],
      ['POST', mine + '/packages/' + pack.id + '/restore', rev],
      ['GET', company + '/agreements'],
      ['POST', company + '/agreements', { ...terms, requestId: uuid() }],
      ['GET', company + '/payments'],
      ['POST', company + '/payments', money],
      ['POST', mine + '/agreements/' + agreed.body.id + '/cancel', { revision: 0 }],
      ['POST', company + '/interactions', { channel: 'CALL', summary: 'x' }],
      ['GET', deal],
      ['PATCH', deal, rev],
      ['POST', deal + '/move', { revision: 0, stageId: pack.id }],
      ['POST', deal + '/confirm', rev],
      ['POST', deal + '/notes', { channel: 'CALL', summary: 'x', requestId: uuid() }],
      ['POST', deal + '/files', form({ file: pdf(), requestId: uuid() })],
      ['GET', mine + '/deal-files/' + fileId],
      ['POST', mine + '/deals', { name: 'x', companyId: rival, requestId: uuid() }],
      ['POST', work + '/progress', { revision: 0, completed: 1, status: 'COMPLETED' }],
      ['POST', work + '/submit', rev],
      ['POST', work + '/files', form({ file: pdf(), requestId: uuid(), revision: '0' })],
      ['GET', mine + '/deliverable-files/' + evidence],
      ['POST', mine + '/registrations/' + seat + '/cancel']
    ];
    const answered: string[] = [];
    for (const [method, path, body] of probes) {
      // A mistyped probe would also answer 404, so each must name a real endpoint.
      const real = matchRoutes(path.slice(1).split('/'));
      assert.ok(
        real.some((route) => route.operation.method === method),
        method + ' ' + path
      );
      const response = await send(full, method, path, body);
      const text = await response.text();
      if (response.status !== 404 || text.includes('Hidden'))
        answered.push(`${method} ${path.slice(mine.length)} ${response.status} ${text}`);
    }
    assert.deepEqual(answered, []);
    for (const path of ['/deals', '/deliverables', '/packages', '/companies', '/registrations']) {
      const response = await send(full, 'GET', mine + path);
      assert.equal(response.status, 200, path);
      assert.ok(!(await response.text()).includes('Hidden'), path);
    }

    // Sales permission alone cannot reserve sponsorship stock.
    const { key: seller } = await makeKey('owner', { scopes: ['sales:write'] });
    assert.equal(await status('POST', dealAt + '/confirm', rev, seller), 403);

    const { key: reader } = await makeKey('owner', { scopes: ['events:read'] });
    assert.equal(
      await status('DELETE', '/team/members/' + owner.id + '?revision=', undefined, all),
      400
    );
    assert.equal(await status('GET', '/events', undefined, reader), 200);
    assert.equal(await status('POST', '/events', { name: 'C' }, reader), 403);

    await assert.rejects(makeKey('owner', { allEvents: false, eventIds: [] }), /one event/);
    await assert.rejects(makeKey('owner', { allEvents: false, eventIds: [a] }), /all events/);
  });

  database('bad requests, revoked keys and lost admin rights are refused', async (db) => {
    await createMember(db, 'owner', 'OWNER');
    const admin = await createMember(db, 'admin', 'ADMIN');
    await createMember(db, 'staff', 'STAFF');
    await assert.rejects(makeKey('staff'), /Forbidden/);
    const { id, key } = await makeKey('owner');
    const status = async (method: string, path: string, body?: object, token = key) =>
      (await send(token, method, path, body)).status;

    assert.equal((await send(null, 'GET', '/events')).status, 401);
    assert.equal(await status('GET', '/events', undefined, 'expo_' + 'x'.repeat(43)), 401);
    assert.equal(await status('GET', '/nothing'), 404);
    assert.equal(await status('DELETE', '/events'), 405);
    assert.equal(await status('GET', '/events/not-an-id'), 404);
    assert.equal(await status('GET', '/events?surprise=1'), 400);
    assert.equal(await status('POST', '/events', { name: 'A', venu: 'Typo' }), 400);
    assert.equal(await status('POST', '/events', {}), 400);
    assert.equal(await status('POST', '/events', { name: 7 }), 400);
    // A running server gives a body-less action an empty stream and no Content-Type.
    const bare = await handleApi(
      new Request(appOrigin + '/api/v1/team/invitations/cm5inv0000000000000000001/revoke', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + key },
        body: new ReadableStream({ start: (controller) => controller.close() }),
        duplex: 'half'
      } as RequestInit)
    );
    assert.equal(bare.status, 404);
    // Admins are managed in the dashboard only.
    assert.equal(
      await status('PATCH', '/team/members/' + admin.id, { revision: 0, grants: [] }),
      403
    );

    const { key: theirs } = await makeKey('admin');
    await send(theirs, 'POST', '/team/invitations', { email: 'friend@example.test' });
    await changeMembership('owner', admin.id, 0, { role: 'STAFF', grants: [] });
    assert.equal(await status('GET', '/events', undefined, theirs), 401);
    assert.equal(await db.invitation.count({ where: { revokedAt: null } }), 0);

    await db.rateLimit.updateMany({
      where: { key: 'api/' + id },
      data: { count: requestsPerMinute, lastRequest: Date.now() }
    });
    const limited = await send(key, 'GET', '/events');
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);

    await revokeApiKey('owner', id);
    assert.equal(await status('GET', '/events'), 401);
  });
});
