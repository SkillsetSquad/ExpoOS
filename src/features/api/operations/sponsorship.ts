import 'server-only';
import { randomUUID } from 'node:crypto';
import {
  changeAssignment,
  confirmAgreement,
  listAssignments
} from '@/features/companies/assignments';
import { editPackages, listPackages } from '@/features/companies/packages';
import { recordSponsorshipPayment, sponsorshipRevenue } from '@/features/companies/sponsorship';
import { page } from '@/features/companies/validation';
import { isoDate, workspaceTransaction } from '@/features/workspace/data';
import { input } from '@/features/workspace/validation';
import { getPrisma } from '@/server/db/prisma';
import { OperationError } from '@/server/entrypoint-policy';
import { after, int, list, obj, revision, sample, str, type Group, type Param } from '../define';

async function findPackage(userId: string, eventId: string, packageId: string) {
  const found = (await listPackages(userId, eventId)).items.find((item) => item.id === packageId);
  if (!found) throw new OperationError(404);
  return found;
}

const packageExample = {
  id: sample.package,
  eventId: sample.event,
  name: 'Gold sponsor',
  description: 'Main stage branding.',
  currency: 'USD',
  price: '15000',
  capacity: 4,
  position: 0,
  archived: false,
  revision: 0,
  assigned: 1,
  remaining: 3,
  benefits: [{ label: 'VIP passes', quantity: 10, unit: 'passes' }],
  deliverables: [
    {
      label: 'Stage banner',
      quantity: 2,
      unit: 'banners',
      department: 'Design',
      ownerId: sample.member,
      deadline: null,
      deadlineOffsetDays: -14
    }
  ]
};

const packageFields: Param[] = [
  str('description', 'Up to 4000 characters.'),
  str('currency', 'Must be the event currency, which is the default.'),
  int('capacity', 'Units on sale. null means unlimited.'),
  list('benefits', 'Up to 50 objects of label, quantity and unit.'),
  list(
    'deliverables',
    'Up to 50 objects of label, quantity, unit, department, ownerId, and deadline or deadlineOffsetDays.'
  )
];

const moveRow = { packageId: sample.package, revision: 0, position: 0 };

const paymentExample = {
  id: sample.payment,
  eventId: sample.event,
  currency: 'USD',
  amount: '7500',
  paidOn: '2027-01-15',
  reference: 'INV-104',
  receiptId: null
};

const agreementExample = {
  id: sample.agreement,
  packageId: sample.package,
  name: 'Gold sponsor',
  description: 'Main stage branding.',
  currency: 'USD',
  units: 1,
  price: '15000',
  unitPrice: '14000',
  total: '14000',
  archived: false,
  revision: 0,
  confirmedAt: sample.time,
  cancelledAt: null,
  benefits: [{ label: 'VIP passes', quantity: 10, unit: 'passes' }],
  deliverables: [
    {
      department: 'Design',
      deadline: '2027-02-26',
      id: sample.deliverable,
      label: 'Stage banner',
      unit: 'banners',
      quantity: 2,
      completed: 0
    }
  ]
};

const setArchived = (archived: boolean): Group['operations'][number] => ({
  id: archived ? 'archive-package' : 'restore-package',
  title: archived ? 'Archive a package' : 'Restore a package',
  method: 'POST',
  path: '/events/{eventId}/packages/{packageId}/' + (archived ? 'archive' : 'restore'),
  access: 'write',
  summary: archived
    ? 'Takes a package off sale. Existing agreements are unaffected.'
    : 'Puts an archived package back on sale.',
  body: [revision],
  example: { body: { revision: 0 } },
  response: packageExample,
  run: async ({ userId, params: { eventId, packageId }, body }) => {
    await editPackages(userId, eventId, 'archive-package', {
      ...(body as object),
      packageId,
      archived
    });
    return findPackage(userId, eventId, packageId);
  }
});

export const packageGroup: Group = {
  id: 'packages',
  title: 'Sponsorship packages',
  description: 'The catalogue of packages an event sells.',
  resource: 'sponsorship',
  operations: [
    {
      id: 'list-packages',
      title: 'List packages',
      method: 'GET',
      path: '/events/{eventId}/packages',
      access: 'read',
      summary: 'Returns the catalogue in display order, with remaining stock.',
      response: {
        currency: 'USD',
        catalogueVersion: 'a1'.repeat(32),
        items: [packageExample]
      },
      run: async ({ userId, params }) => {
        const { currency, catalogueVersion, items } = await listPackages(userId, params.eventId);
        return { currency, catalogueVersion, items };
      }
    },
    {
      id: 'create-package',
      title: 'Create a package',
      method: 'POST',
      path: '/events/{eventId}/packages',
      access: 'write',
      status: 201,
      summary: 'Adds a package to the end of the catalogue.',
      body: [
        str('name', 'Up to 160 characters.', true),
        str('price', 'Decimal string.', true),
        ...packageFields,
        str(
          'requestId',
          '20 to 40 lowercase letters and digits that you choose. It becomes the package ID, so a retry cannot create a second package.'
        )
      ],
      example: {
        body: {
          name: 'Gold sponsor',
          price: '15000',
          capacity: 4,
          benefits: [{ label: 'VIP passes', quantity: 10, unit: 'passes' }]
        }
      },
      response: packageExample,
      run: async ({ userId, params: { eventId }, body }) => {
        const { currency } = await listPackages(userId, eventId);
        const data = {
          currency,
          capacity: null,
          benefits: [],
          deliverables: [],
          requestId: randomUUID().replaceAll('-', ''),
          ...(body as object)
        };
        await editPackages(userId, eventId, 'save-package', data);
        return findPackage(userId, eventId, data.requestId);
      }
    },
    {
      id: 'update-package',
      title: 'Update a package',
      method: 'PATCH',
      path: '/events/{eventId}/packages/{packageId}',
      access: 'write',
      summary:
        'Changes the fields you send. benefits and deliverables are replaced as whole lists.',
      body: [
        revision,
        str('name', 'Up to 160 characters.'),
        str('price', 'Decimal string.'),
        ...packageFields
      ],
      example: { body: { revision: 0, price: '16000' } },
      response: packageExample,
      run: async ({ userId, params: { eventId, packageId }, body }) => {
        const row = await getPrisma().sponsorshipPackage.findFirst({
          where: { id: packageId, eventId },
          include: { lines: { orderBy: { position: 'asc' } } }
        });
        if (!row) throw new OperationError(404);
        await editPackages(userId, eventId, 'save-package', {
          name: row.name,
          description: row.description,
          price: row.price.toFixed(),
          currency: row.currency,
          capacity: row.capacity,
          benefits: row.lines
            .filter((line) => !line.deliverable)
            .map(({ label, quantity, unit }) => ({ label, quantity, unit })),
          deliverables: row.lines
            .filter((line) => line.deliverable)
            .map((line) => ({
              label: line.label,
              quantity: line.quantity,
              unit: line.unit,
              department: line.department,
              ownerId: line.ownerId,
              deadlineOffsetDays: line.deadlineOffsetDays,
              deadline: isoDate(line.deadline)
            })),
          ...(body as { revision: number }),
          packageId
        });
        return findPackage(userId, eventId, packageId);
      }
    },
    setArchived(true),
    setArchived(false),
    {
      id: 'reorder-packages',
      title: 'Reorder packages',
      method: 'POST',
      path: '/events/{eventId}/packages/reorder',
      access: 'write',
      summary: 'Moves one package to the position of another.',
      body: [
        obj('source', 'packageId, revision and position of the package to move.', true),
        obj('target', 'packageId, revision and position of the package it replaces.', true),
        str('catalogueVersion', 'From List packages.', true)
      ],
      example: {
        body: {
          source: moveRow,
          target: { ...moveRow, position: 1 },
          catalogueVersion: 'a1'.repeat(32)
        }
      },
      response: { saved: true },
      run: ({ userId, params, body }) =>
        editPackages(userId, params.eventId, 'reorder-packages', body)
    }
  ]
};

export const agreementGroup: Group = {
  id: 'agreements',
  title: 'Agreements and payments',
  description: 'Confirmed packages, and the money received and refunded for them.',
  resource: 'sponsorship',
  operations: [
    {
      id: 'list-agreements',
      title: 'List agreements',
      method: 'GET',
      path: '/events/{eventId}/companies/{companyId}/agreements',
      access: 'read',
      summary: 'Returns the packages confirmed for a company, including cancelled ones.',
      response: { items: [agreementExample] },
      run: ({ userId, params }) => listAssignments(userId, params.eventId, params.companyId)
    },
    {
      id: 'create-agreement',
      title: 'Confirm an agreement',
      method: 'POST',
      path: '/events/{eventId}/companies/{companyId}/agreements',
      access: 'write',
      status: 201,
      summary:
        'Reserves package stock for a company and creates its deliverables. It records no payment.',
      notes: ['Every deliverable line of the package needs a department, owner and deadline.'],
      body: [
        str('packageId', 'A package of this event.', true),
        { ...revision, description: 'The package revision.' },
        int('units', 'Number of units.', true),
        str('unitPrice', 'Agreed price per unit, as a decimal string.', true),
        str('requestId', 'A UUID you generate. A retry with it returns the same agreement.', true)
      ],
      example: {
        body: {
          packageId: sample.package,
          revision: 0,
          units: 1,
          unitPrice: '14000',
          requestId: sample.requestId
        }
      },
      response: { id: sample.agreement },
      errors: [[409, 'The package changed, or not enough units remain.']],
      run: async ({ userId, params: { eventId, companyId }, body }) => ({
        id: await workspaceTransaction((tx) =>
          confirmAgreement(tx, userId, eventId, { ...(body as object), companyId })
        )
      })
    },
    {
      id: 'cancel-agreement',
      title: 'Cancel an agreement',
      method: 'POST',
      path: '/events/{eventId}/agreements/{agreementId}/cancel',
      access: 'write',
      summary: 'Releases the units and freezes delivery progress. Payments already recorded stay.',
      body: [{ ...revision, description: 'The agreement revision.' }],
      example: { body: { revision: 0 } },
      response: { saved: true },
      run: ({ userId, params, body }) =>
        changeAssignment(userId, params.eventId, 'cancel-package', {
          ...(body as object),
          assignmentId: params.agreementId
        })
    },
    {
      id: 'list-payments',
      title: 'List event payments',
      method: 'GET',
      path: '/events/{eventId}/companies/{companyId}/payments',
      access: 'read',
      summary: 'Returns receipts and refunds for one company at one event, with totals.',
      notes: ['A refund has a negative amount and the receiptId it refunds.'],
      query: [after],
      response: {
        items: [paymentExample],
        nextCursor: null,
        totals: [{ currency: 'USD', amount: '7500' }]
      },
      run: async ({ userId, params: { eventId, companyId }, query }) => {
        const result = await sponsorshipRevenue(
          userId,
          companyId,
          input(page, query).after,
          eventId
        );
        return { ...result, nextCursor: result.nextCursor ?? null };
      }
    },
    {
      id: 'record-payment',
      title: 'Record a payment or refund',
      method: 'POST',
      path: '/events/{eventId}/companies/{companyId}/payments',
      access: 'write',
      status: 201,
      summary: 'Records money already received, or refunded against a receipt. It charges no one.',
      body: [
        str('requestId', 'A UUID you generate. A retry with it records nothing twice.', true),
        str('currency', 'ISO 4217 code.', true),
        str('amount', 'Positive decimal string, also for refunds.', true),
        str('paidOn', 'YYYY-MM-DD.', true),
        str('reference', 'Invoice or transaction number.'),
        str('receiptId', 'Set this to record a refund of that receipt.')
      ],
      example: {
        body: {
          requestId: sample.requestId,
          currency: 'USD',
          amount: '7500',
          paidOn: '2027-01-15',
          reference: 'INV-104'
        }
      },
      response: paymentExample,
      errors: [[409, 'The request ID was used for different details, or the refund is too large.']],
      run: ({ userId, params, body }) =>
        recordSponsorshipPayment(userId, params.eventId, {
          ...(body as object),
          companyId: params.companyId
        })
    },
    {
      id: 'list-company-payments',
      title: 'List all payments of a company',
      method: 'GET',
      path: '/companies/{companyId}/payments',
      access: 'read',
      summary: 'Returns receipts and refunds across every event.',
      query: [after],
      response: {
        items: [paymentExample],
        nextCursor: null,
        totals: [{ currency: 'USD', amount: '7500' }]
      },
      run: async ({ userId, params, query }) => {
        const result = await sponsorshipRevenue(userId, params.companyId, input(page, query).after);
        return { ...result, nextCursor: result.nextCursor ?? null };
      }
    }
  ]
};
