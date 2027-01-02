// Calls every endpoint through the real router. Skipped without TEST_DATABASE_URL.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/expoos-client';
import { createApiKey, revokeApiKey } from '@/features/api/keys';
import type { Operation } from '@/features/api/define';
import { updateForm } from '@/features/forms/service';
import { findDocs, keyedGroups, matchRoutes } from '@/features/api/registry';
import { handleApi } from '@/features/api/router';
import { allScopes, requestsPerMinute } from '@/features/api/scopes';
import { appOrigin } from '@/features/auth/config';
import { catalogue as publicTickets } from '@/features/tickets/public';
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

    const shop = { eventId };
    const category = await call('ticket-types/create-ticket-category', {
      params: shop,
      body: { name: 'Visitors' }
    });
    const spare = await call('ticket-types/create-ticket-category', {
      params: shop,
      body: { name: 'Trade' }
    });
    await call('ticket-types/update-ticket-category', {
      params: { eventId, categoryId: spare.id },
      body: { name: 'Trade visitors' }
    });
    await call('ticket-types/reorder-ticket-categories', {
      params: shop,
      body: { ids: [spare.id, category.id] }
    });
    await call('ticket-types/list-ticket-categories', { params: shop });
    await call('ticket-types/set-ticket-capacity', { params: shop, body: { capacity: 100 } });
    const sponsors = await call('ticket-types/create-allocation', {
      params: shop,
      body: { name: 'Sponsors', capacity: 10, counting: 'PER_DAY' }
    });
    const sponsorPath = { eventId, allocationId: sponsors.id };
    await call('ticket-types/update-allocation', { params: sponsorPath, body: { capacity: 12 } });
    const planned = await call('ticket-types/get-ticket-capacity', { params: shop });
    assert.equal(planned.allocations[0].capacity, 12);
    await call('ticket-types/delete-allocation', { params: sponsorPath });
    const draft = {
      requestId: uuid(),
      name: 'Visitor pass',
      inventory: 10,
      categoryId: category.id
    };
    const pass = await call('ticket-types/create-ticket-type', { params: shop, body: draft });
    assert.equal(pass.control, 'DRAFT');
    const passPath = { eventId, ticketTypeId: pass.id };
    const bigger = await call('ticket-types/update-ticket-type', {
      params: passPath,
      body: { revision: pass.revision, inventory: 20 }
    });
    assert.equal(bigger.name, 'Visitor pass');
    assert.equal(bigger.inventory, 20);
    let onSale = await call('ticket-types/open-ticket-type', {
      params: passPath,
      body: { revision: bigger.revision }
    });
    onSale = await call('ticket-types/pause-ticket-type', {
      params: passPath,
      body: { revision: onSale.revision }
    });
    onSale = await call('ticket-types/open-ticket-type', {
      params: passPath,
      body: { revision: onSale.revision }
    });

    const holder = async (firstName: string) =>
      (
        await call('registrations/create-registration', {
          params: shop,
          body: { firstName, email: firstName.toLowerCase() + '@example.test' }
        })
      ).id as string;
    const pat = await holder('Pat');
    const issue = { requestId: uuid(), ticketTypeId: pass.id, registrationId: pat };
    const ticket = await call('tickets/issue-ticket', { params: shop, body: issue });
    assert.equal(ticket.status, 'issued');
    const held = await call('tickets/list-tickets', { params: shop });
    assert.equal(held.items[0].attendeeName, 'Pat');
    const exchangeType = await call('ticket-types/create-ticket-type', {
      params: shop,
      body: { requestId: uuid(), name: 'Alternate pass', inventory: 5, control: 'OPEN' }
    });
    const replacement = await call('tickets/exchange-ticket', {
      params: { eventId, ticketId: ticket.id },
      body: {
        targetTicketTypeId: exchangeType.id,
        requestId: uuid(),
        reason: 'Attendee changed pass'
      }
    });
    await call('tickets/void-ticket', { params: { eventId, ticketId: replacement.id } });

    const reserve = () =>
      call('reservations/create-reservation', {
        params: shop,
        body: { requestId: uuid(), ticketTypeId: pass.id }
      });
    const formDefinition = {
      title: 'Questions',
      sections: [{ key: 'questions', title: 'Questions' }],
      fields: [
        {
          key: 'meal',
          section: 'questions',
          type: 'dropdown',
          label: 'Lunch choice',
          required: true,
          filterable: true,
          options: [{ key: 'vegetarian', label: 'Vegetarian lunch' }]
        }
      ]
    };
    const template = await call('form-templates/create-template', {
      body: { title: 'Template', requestId: uuid() }
    });
    const tp = { formId: template.id };
    await call('form-templates/list-templates');
    await call('form-templates/get-template', { params: tp });
    const savedTemplate = await call('form-templates/save-template', {
      params: tp,
      body: { requestId: uuid(), revision: template.revision, definition: formDefinition }
    });
    await call('form-templates/duplicate-template', {
      params: tp,
      body: { requestId: uuid(), revision: savedTemplate.revision, title: 'Template copy' }
    });
    const formDraft = await call('forms/create-form', {
      params: shop,
      body: { title: 'Attendee questions', requestId: uuid(), templateId: template.id }
    });
    await call('form-templates/archive-template', {
      params: tp,
      body: { requestId: uuid(), revision: savedTemplate.revision, reason: 'Old template' }
    });
    const fp = { eventId, formId: formDraft.id };
    await call('forms/list-forms', { params: shop });
    await call('forms/get-form', { params: fp });
    const savedForm = await call('forms/save-form', {
      params: fp,
      body: { requestId: uuid(), revision: formDraft.revision, definition: formDefinition }
    });
    const copy = await call('forms/duplicate-form', {
      params: fp,
      body: { requestId: uuid(), revision: savedForm.revision, title: 'Questions copy' }
    });
    await call('forms/archive-form', {
      params: { eventId, formId: copy.id },
      body: { requestId: uuid(), revision: copy.revision, reason: 'Unused' }
    });
    await call('forms/preview-form', { params: fp, body: { answers: { meal: 'vegetarian' } } });

    const dropped = await reserve();
    await call('reservations/list-reservations', { params: shop });
    await call('reservations/release-reservation', {
      params: { eventId, reservationId: dropped.id }
    });
    const publish = { requestId: uuid(), revision: savedForm.revision };
    const version = await call('forms/publish-form', { params: fp, body: publish });
    assert.deepEqual(await call('forms/publish-form', { params: fp, body: publish }), version);
    const reserved = await reserve();
    const rp = { eventId, reservationId: reserved.id };
    const pinned = await call('reservations/get-reservation-forms', { params: rp });
    assert.equal(pinned.items[0].versionId, version.id);

    const revised = await call('forms/save-form', {
      params: fp,
      body: {
        requestId: uuid(),
        revision: version.revision,
        definition: {
          ...formDefinition,
          fields: [
            {
              ...formDefinition.fields[0],
              label: 'New lunch label',
              options: [{ key: 'vegan', label: 'Vegan lunch' }]
            }
          ]
        }
      }
    });
    const nextVersion = await call('forms/publish-form', {
      params: fp,
      body: { requestId: uuid(), revision: revised.revision }
    });
    await call('forms/list-versions', { params: fp });
    const confirmation = { firstName: 'Ria', email: 'ria@example.test' };
    for (const answers of [undefined, [{ versionId: nextVersion.id, values: { meal: 'vegan' } }]]) {
      const response = await send(
        key,
        'POST',
        '/events/' + eventId + '/reservations/' + reserved.id + '/confirm',
        {
          ...confirmation,
          ...(answers ? { answers } : {})
        }
      );
      assert.equal(response.status, 400);
    }
    const seated = await call('reservations/confirm-reservation', {
      params: rp,
      body: {
        ...confirmation,
        answers: [{ versionId: version.id, values: { meal: 'vegetarian' } }]
      }
    });
    assert.equal(seated.status, 'issued');
    const stored = await db.formSubmission.findFirstOrThrow({ include: { registration: true } });
    assert.equal(stored.versionId, version.id);
    assert.deepEqual(stored.registration.answers, [
      { question: 'Lunch choice', answer: 'Vegetarian lunch' }
    ]);
    const filtered = await call('forms/filter-answers', {
      params: shop,
      query: { versionId: version.id, field: 'meal', value: 'vegetarian' }
    });
    assert.deepEqual(filtered.items, [{ id: stored.id, registrationId: stored.registrationId }]);
    const withdrawing = await reserve();
    const nextPin = await db.formPin.findFirstOrThrow({ where: { holdId: withdrawing.id } });
    assert.equal(nextPin.versionId, nextVersion.id);
    await call('forms/withdraw-version', {
      params: fp,
      body: {
        requestId: uuid(),
        revision: nextVersion.revision,
        versionId: nextVersion.id,
        reason: 'Choice list corrected'
      }
    });
    assert.ok(
      (await db.ticketHold.findUniqueOrThrow({ where: { id: withdrawing.id } })).releasedAt
    );
    assert.equal(await db.formSubmission.count(), 1);
    await call('ticket-types/release-cancelled-places', { params: shop });
    await call('ticket-types/list-capacity-movements', { params: shop });
    await call('ticket-types/set-ticket-capacity', {
      params: shop,
      body: { cancellationPolicy: 'KEEP', publicCheckout: true }
    });
    await call('registrations/cancel-registration', { params: { eventId, registrationId: pat } });
    await call('ticket-types/release-retained-places', {
      params: shop,
      body: {
        registrationIds: [pat],
        confirm: true,
        reason: 'Attendee returned the place',
        requestId: uuid()
      }
    });
    const waitlistType = await call('ticket-types/create-ticket-type', {
      params: shop,
      body: {
        requestId: uuid(),
        name: 'Standby pass',
        inventory: 1,
        control: 'OPEN',
        waitlistEligible: true
      }
    });
    await db.event.update({ where: { id: eventId }, data: { waitlistEnabled: true } });
    await db.emailSettings.upsert({
      where: { organizationId },
      create: {
        organizationId,
        hostname: 'smtp.example.test',
        passwordEncrypted: 'test',
        fromAddress: 'sender@example.test'
      },
      update: {
        hostname: 'smtp.example.test',
        passwordEncrypted: 'test',
        fromAddress: 'sender@example.test'
      }
    });
    const waitlistEntry = await db.waitlistEntry.create({
      data: { eventId, ticketId: waitlistType.id, emailKey: 'waitlist@example.test' }
    });
    await call('ticket-types/list-waitlist-entries', { params: shop });
    await call('ticket-types/offer-waitlist-entry', {
      params: { eventId, entryId: waitlistEntry.id },
      body: { revision: 0, reason: 'A place opened', requestId: uuid() }
    });
    await call('ticket-types/cancel-waitlist-entry', {
      params: { eventId, entryId: waitlistEntry.id },
      body: { revision: 1, reason: 'Attendee asked to cancel', requestId: uuid() }
    });
    await db.emailSettings.update({ where: { organizationId }, data: { hostname: null } });
    const replacementPat = await holder('PatReplacement');

    const speaker = await call('ticket-types/create-ticket-type', {
      params: shop,
      body: {
        requestId: uuid(),
        name: 'Speaker pass',
        inventory: 10,
        visibility: 'INVITE_ONLY',
        approvalRequired: true,
        control: 'OPEN'
      }
    });
    const speakerPath = { eventId, ticketTypeId: speaker.id };
    const invite = await call('ticket-types/create-ticket-credential', {
      params: speakerPath,
      body: { registrationId: replacementPat }
    });
    const replaced = await call('ticket-types/rotate-ticket-credential', {
      params: { ...speakerPath, credentialId: invite.id }
    });
    const waiting = await call('tickets/issue-ticket', {
      params: shop,
      body: {
        requestId: uuid(),
        ticketTypeId: speaker.id,
        registrationId: replacementPat,
        token: replaced.secret
      }
    });
    assert.equal(waiting.status, 'pending');
    assert.equal(waiting.code, null);
    await call('tickets/list-ticket-requests', { params: shop });
    const approved = await call('tickets/approve-ticket-request', {
      params: { eventId, ticketRequestId: waiting.id }
    });
    assert.equal(approved.status, 'issued');
    const asked = await call('tickets/issue-ticket', {
      params: shop,
      body: { requestId: uuid(), ticketTypeId: speaker.id, registrationId: await holder('Max') }
    });
    await call('tickets/decline-ticket-request', {
      params: { eventId, ticketRequestId: asked.id },
      body: { reason: 'Full' }
    });
    await call('ticket-types/list-ticket-types', { params: shop });
    await call('ticket-types/revoke-ticket-credential', {
      params: { ...speakerPath, credentialId: replaced.id }
    });

    const { slug } = await call('events/get-event', { params: shop });
    differences.push(
      ...drift(
        findDocs('public-website', 'list-public-tickets')!.operation.response,
        await publicTickets(slug),
        'public-website/list-public-tickets'
      )
    );
    await call('ticket-types/archive-ticket-type', {
      params: passPath,
      body: { revision: onSale.revision }
    });
    await call('ticket-types/delete-ticket-category', {
      params: { eventId, categoryId: spare.id }
    });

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

    const inA = '/events/' + a + '/forms';
    const inB = '/events/' + b + '/forms';
    assert.equal(await status('GET', inA), 403);
    const { key: editor } = await makeKey('owner', {
      allEvents: false,
      eventIds: [a],
      scopes: ['forms:write']
    });
    const otherForm = (await post(inB, { title: 'Hidden form', requestId: uuid() })).body.id;
    const importedTemplate = (
      await post('/form-templates', { title: 'Shared template', requestId: uuid() })
    ).body.id;
    assert.equal(await status('GET', inA, undefined, editor), 200);
    assert.equal(await status('GET', inA + '/' + otherForm, undefined, editor), 404);
    assert.equal(await status('GET', inB, undefined, editor), 404);
    assert.equal(await status('GET', '/form-templates', undefined, editor), 403);
    assert.equal(
      await status(
        'POST',
        inA,
        { title: 'Scoped copy', templateId: importedTemplate, requestId: uuid() },
        editor
      ),
      404
    );
    assert.equal(
      await status(
        'GET',
        inA + '/answers?versionId=' + otherForm + '&field=meal&value=a',
        undefined,
        editor
      ),
      403
    );

    const formManager = await createMember(db, 'form-manager', 'STAFF');
    await db.event.update({ where: { id: a }, data: { managerId: formManager.id } });
    await assert.rejects(
      updateForm('form-manager', a, 'create', null, {
        title: 'Unauthorized template copy',
        templateId: importedTemplate,
        requestId: uuid()
      }),
      { status: 403 }
    );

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
    const shopB = '/events/' + b;
    const category = (await post(shopB + '/ticket-categories', { name: 'Hidden category' })).body;
    const kind = async (name: string, extra: object) =>
      (
        await post(shopB + '/ticket-types', {
          requestId: uuid(),
          name,
          inventory: 10,
          control: 'OPEN',
          ...extra
        })
      ).body.id as string;
    const open = await kind('Hidden pass', {});
    const checked = await kind('Hidden speaker', { approvalRequired: true, visibility: 'HIDDEN' });
    const secret = (await post(shopB + '/ticket-types/' + checked + '/credentials', {})).body;
    const sold = (
      await post(shopB + '/tickets', {
        requestId: uuid(),
        ticketTypeId: open,
        registrationId: seat
      })
    ).body;
    assert.equal(sold.status, 'issued', JSON.stringify(sold));
    const waiting = (
      await post(shopB + '/tickets', {
        requestId: uuid(),
        ticketTypeId: checked,
        firstName: 'Hiddenwaiting',
        email: 'waiting@example.test'
      })
    ).body;
    assert.equal(waiting.status, 'pending', JSON.stringify(waiting));
    const allocation = (
      await post(shopB + '/allocations', {
        name: 'Hidden allocation',
        capacity: 2,
        counting: 'PER_DAY'
      })
    ).body;
    const reservation = (
      await post(shopB + '/reservations', { requestId: uuid(), ticketTypeId: open })
    ).body;
    assert.ok(allocation.id && reservation.id, JSON.stringify([allocation, reservation]));

    const { key: full } = await makeKey('owner', {
      allEvents: false,
      eventIds: [a],
      scopes: ['companies', 'sponsorship', 'sales', 'deliverables', 'attendees', 'tickets'].map(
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
      ['POST', mine + '/registrations/' + seat + '/cancel'],
      ['PATCH', mine + '/ticket-types/' + open, rev],
      ['POST', mine + '/ticket-types/' + open + '/open', rev],
      ['POST', mine + '/ticket-types/' + open + '/pause', rev],
      ['POST', mine + '/ticket-types/' + open + '/archive', rev],
      ['POST', mine + '/ticket-types/' + checked + '/credentials', {}],
      ['POST', mine + '/ticket-types/' + checked + '/credentials/' + secret.id + '/rotate'],
      ['POST', mine + '/ticket-types/' + checked + '/credentials/' + secret.id + '/revoke'],
      ['PATCH', mine + '/ticket-categories/' + category.id, { name: 'x' }],
      ['DELETE', mine + '/ticket-categories/' + category.id],
      ['POST', mine + '/tickets', { requestId: uuid(), ticketTypeId: open, registrationId: seat }],
      ['POST', mine + '/tickets/' + sold.id + '/void'],
      ['POST', mine + '/ticket-requests/' + waiting.id + '/approve'],
      ['POST', mine + '/ticket-requests/' + waiting.id + '/decline', { reason: 'x' }],
      ['PATCH', mine + '/allocations/' + allocation.id, { capacity: 1 }],
      ['DELETE', mine + '/allocations/' + allocation.id],
      ['POST', mine + '/reservations', { requestId: uuid(), ticketTypeId: open }],
      [
        'POST',
        mine + '/reservations/' + reservation.id + '/confirm',
        { firstName: 'x', email: 'x@example.test' }
      ],
      ['POST', mine + '/reservations/' + reservation.id + '/release']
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
    for (const path of [
      '/deals',
      '/deliverables',
      '/packages',
      '/companies',
      '/registrations',
      '/ticket-types',
      '/ticket-categories',
      '/tickets',
      '/ticket-requests',
      '/ticket-capacity',
      '/reservations'
    ]) {
      const response = await send(full, 'GET', mine + path);
      assert.equal(response.status, 200, path);
      assert.ok(!(await response.text()).includes('Hidden'), path);
    }

    // An event key sells to its own registrations, and sees the names captured for this event.
    const pass = (
      await post(
        mine + '/ticket-types',
        {
          requestId: uuid(),
          name: 'Pass',
          inventory: 10,
          control: 'OPEN'
        },
        full
      )
    ).body.id;
    const own = (await (await send(full, 'GET', mine + '/registrations?q=known')).json()).items[0];
    const order = { requestId: uuid(), ticketTypeId: pass };
    for (const person of [
      { firstName: 'Probe', email: 'hidden@rival.example' },
      { attendeeId: known.id }
    ])
      assert.equal(await status('POST', mine + '/tickets', { ...order, ...person }, full), 403);
    const bought = await post(mine + '/tickets', { ...order, registrationId: own.id }, full);
    assert.equal(bought.status, 201, JSON.stringify(bought.body));
    const holders = await (await send(full, 'GET', mine + '/tickets')).text();
    assert.ok(holders.includes('"attendeeName":"Form"'), holders);
    assert.ok(!holders.includes('Hidden') && !holders.includes(known.id));

    // A personal invitation made in the dashboard or by a wider key names nobody to an event key.
    const guest = await post(mine + '/ticket-types', {
      requestId: uuid(),
      name: 'Guest',
      inventory: 5,
      visibility: 'INVITE_ONLY',
      control: 'OPEN'
    });
    const invited = await post(mine + '/ticket-types/' + guest.body.id + '/credentials', {
      attendeeId: known.id
    });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const types = await (await send(full, 'GET', mine + '/ticket-types')).text();
    assert.ok(types.includes(invited.body.id) && !types.includes('Hidden'));

    // Approving would copy a shared profile into this event, so an event key cannot do it.
    const vip = await post(mine + '/ticket-types', {
      requestId: uuid(),
      name: 'Approval',
      inventory: 5,
      control: 'OPEN',
      approvalRequired: true
    });
    const asked = await post(mine + '/tickets', {
      requestId: uuid(),
      ticketTypeId: vip.body.id,
      firstName: 'Hiddenrequest',
      email: 'request@example.test'
    });
    assert.equal(asked.body.status, 'pending', JSON.stringify(asked.body));
    const decision = mine + '/ticket-requests/' + asked.body.id + '/approve';
    assert.equal(await status('POST', decision, {}, full), 403);
    const seen = await (await send(full, 'GET', mine + '/registrations')).text();
    assert.ok(!seen.includes('Hiddenrequest'), seen);
    assert.equal((await post(decision, {})).body.status, 'issued');

    // Turning tax on without a rate is refused, not saved as 0%.
    const taxed = { pricing: 'PAID', price: '5', taxMode: 'EXCLUSIVE', taxLabel: 'VAT' };
    const untaxed = { requestId: uuid(), name: 'Untaxed', inventory: 5 };
    assert.equal(
      (await post(mine + '/ticket-types', { ...untaxed, requestId: uuid(), ...taxed })).status,
      400
    );
    const flat = (await post(mine + '/ticket-types', untaxed)).body;
    assert.equal(
      await status('PATCH', mine + '/ticket-types/' + flat.id, { revision: 0, ...taxed }, all),
      400
    );

    // Ticket holders are attendees, so selling also needs that permission.
    const { key: shopkeeper } = await makeKey('owner', { scopes: ['tickets:write'] });
    assert.equal(await status('GET', mine + '/ticket-types', undefined, shopkeeper), 200);
    assert.equal(await status('GET', mine + '/tickets', undefined, shopkeeper), 403);
    const another = { ...order, requestId: uuid(), registrationId: own.id };
    assert.equal(await status('POST', mine + '/tickets', another, shopkeeper), 403);
    const credential = mine + '/ticket-types/' + guest.body.id + '/credentials/' + invited.body.id;
    assert.equal(await status('POST', credential + '/rotate', undefined, shopkeeper), 403);
    assert.equal(await status('POST', credential + '/revoke', undefined, shopkeeper), 403);
    const hiddenInvites = await (await send(shopkeeper, 'GET', mine + '/ticket-types')).text();
    assert.ok(!hiddenInvites.includes(invited.body.id));
    const { key: registrar } = await makeKey('owner', { scopes: ['attendees:write'] });
    assert.equal(await status('POST', mine + '/tickets', another, registrar), 403);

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
