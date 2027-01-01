import 'server-only';
import type { Deal, Details } from '@/features/sales/api';
import { salesOperation, salesPipeline } from '@/features/sales/service';
import { OperationError } from '@/server/entrypoint-policy';
import { file, int, list, obj, revision, sample, str, type Group, type Param } from '../define';

async function findDeal(userId: string, eventId: string, dealId: string) {
  const pipeline = await salesPipeline(userId, eventId, dealId);
  const deal = pipeline.deals.find((item) => item.id === dealId);
  if (!deal) throw new OperationError(404);
  return deal;
}

async function dealWithHistory(userId: string, eventId: string, dealId: string) {
  const deal = await findDeal(userId, eventId, dealId);
  const details = (await salesOperation(
    userId,
    eventId,
    'details',
    { id: dealId },
    false
  )) as Details;
  return { ...deal, ...details };
}

const write = (userId: string, eventId: string, operation: string, body: unknown) =>
  salesOperation(userId, eventId, operation, body, true);

const dealExample = {
  id: sample.deal,
  name: 'Acme · Gold sponsorship',
  companyId: sample.company,
  companyName: 'Acme Markets',
  stageId: sample.stage,
  contactId: sample.contact,
  contactName: 'Sam Lee',
  salespersonId: sample.member,
  salespersonName: 'Priya Shah',
  revision: 0,
  value: '14000',
  currency: 'USD',
  expectedClose: '2027-02-01',
  dueAt: sample.time,
  closedAt: null,
  lostReason: null,
  proposal: {
    dealId: sample.deal,
    packageId: sample.package,
    revision: 0,
    name: 'Gold sponsor',
    price: '15000',
    units: 1,
    unitPrice: '14000',
    assignmentId: null,
    assignmentCancelled: false
  }
};

const dealFields: Param[] = [
  str('contactId', 'A contact assigned to this company for the event.'),
  str('salespersonId', 'A person from Get the pipeline, or null.'),
  str('currency', 'ISO 4217 code. Defaults to the event currency.'),
  str('value', 'Decimal string. Ignored when a proposal sets the value.'),
  str('expectedClose', 'YYYY-MM-DD.'),
  obj('proposal', 'packageId, revision, units and unitPrice, or null for no package.'),
  str('dueLocal', 'Follow-up as YYYY-MM-DDTHH:mm in the event timezone. null completes it.'),
  str('timezone', 'Send with dueLocal to fail if the event timezone changed.')
];

const pipelineExample = {
  version: 0,
  timezone: 'Asia/Dubai',
  currency: 'USD',
  stages: [{ id: sample.stage, name: 'New', outcome: 'OPEN' }],
  reasons: [{ id: 'cm5rsn0000000000000000001', name: 'Budget' }],
  people: [{ id: sample.member, name: 'Priya Shah' }]
};

export const salesGroup: Group = {
  id: 'sales',
  title: 'Sales CRM',
  description: 'Each event’s pipeline: stages, deals, follow-ups, notes and files.',
  resource: 'sales',
  operations: [
    {
      id: 'get-pipeline',
      title: 'Get the pipeline',
      method: 'GET',
      path: '/events/{eventId}/sales/pipeline',
      access: 'read',
      summary: 'Returns the stages, lost reasons and salespeople of an event.',
      response: pipelineExample,
      run: async ({ userId, params }) => {
        const {
          manager: _,
          memberId: __,
          deals: ___,
          ...pipeline
          // An empty ID matches no deal, and none are wanted here.
        } = await salesPipeline(userId, params.eventId, '');
        return pipeline;
      }
    },
    {
      id: 'update-pipeline',
      title: 'Update the pipeline',
      method: 'PUT',
      path: '/events/{eventId}/sales/pipeline',
      access: 'write',
      summary: 'Replaces the open stages and the lost reasons. Won and Lost always remain.',
      body: [
        int('version', 'From Get the pipeline.', true),
        list(
          'stages',
          'Open stages in order, as objects of id (for existing ones) and name.',
          true
        ),
        list('reasons', 'Lost reasons, as objects of id (for existing ones) and name.', true),
        obj('transfers', 'Maps a removed stage ID to the stage that receives its deals.')
      ],
      example: {
        body: {
          version: 0,
          stages: [{ id: sample.stage, name: 'New' }, { name: 'Verbal yes' }],
          reasons: [{ name: 'Budget' }]
        }
      },
      response: { saved: true },
      run: ({ userId, params, body }) => write(userId, params.eventId, 'configure', body)
    },
    {
      id: 'list-deals',
      title: 'List deals',
      method: 'GET',
      path: '/events/{eventId}/deals',
      access: 'read',
      summary: 'Returns the event’s deals, newest first.',
      query: [
        str('stageId', 'Only this stage.'),
        str('companyId', 'Only this company.'),
        str('salespersonId', 'Only this salesperson.')
      ],
      response: { items: [dealExample] },
      run: async ({ userId, params, query }) => {
        const { deals } = await salesPipeline(userId, params.eventId);
        const filters = Object.entries(query) as [keyof Deal, string][];
        return {
          items: deals.filter((deal) => filters.every(([key, value]) => deal[key] === value))
        };
      }
    },
    {
      id: 'get-deal',
      title: 'Get a deal',
      method: 'GET',
      path: '/events/{eventId}/deals/{dealId}',
      access: 'read',
      summary: 'Returns a deal with its activity and attached files.',
      response: {
        ...dealExample,
        activity: [
          {
            id: 'cm5log0000000000000000001',
            author: 'Priya Shah',
            text: 'Created in New',
            at: sample.time
          }
        ],
        attachments: [{ id: sample.file, name: 'proposal.pdf' }]
      },
      run: ({ userId, params }) => dealWithHistory(userId, params.eventId, params.dealId)
    },
    {
      id: 'create-deal',
      title: 'Create a deal',
      method: 'POST',
      path: '/events/{eventId}/deals',
      access: 'write',
      status: 201,
      summary: 'Opens a deal in the first stage. The company must already be linked to the event.',
      body: [
        str('name', 'Up to 160 characters.', true),
        str('companyId', 'A company of this event.', true),
        str('requestId', 'A UUID you generate. A retry with it returns the same deal.', true),
        ...dealFields
      ],
      example: {
        body: {
          name: 'Acme · Gold sponsorship',
          companyId: sample.company,
          value: '14000',
          requestId: sample.requestId
        }
      },
      response: dealExample,
      run: async ({ userId, params: { eventId }, body }) => {
        const { currency } = await salesPipeline(userId, eventId, '');
        const result = (await write(userId, eventId, 'save', {
          salespersonId: null,
          currency,
          value: '0',
          expectedClose: null,
          proposal: null,
          ...(body as object)
        })) as { id: string };
        return findDeal(userId, eventId, result.id);
      }
    },
    {
      id: 'update-deal',
      title: 'Update a deal',
      method: 'PATCH',
      path: '/events/{eventId}/deals/{dealId}',
      access: 'write',
      summary: 'Changes the fields you send. The company cannot change.',
      body: [revision, str('name', 'Up to 160 characters.'), ...dealFields],
      example: { body: { revision: 0, value: '12500' } },
      response: dealExample,
      run: async ({ userId, params: { eventId, dealId }, body }) => {
        const deal = await findDeal(userId, eventId, dealId);
        const proposal = deal.proposal;
        await write(userId, eventId, 'save', {
          name: deal.name,
          companyId: deal.companyId,
          salespersonId: deal.salespersonId,
          currency: deal.currency,
          value: deal.value,
          expectedClose: deal.expectedClose,
          proposal: proposal && {
            packageId: proposal.packageId,
            revision: proposal.revision,
            units: proposal.units,
            unitPrice: proposal.unitPrice
          },
          ...(body as object),
          id: dealId
        });
        return findDeal(userId, eventId, dealId);
      }
    },
    {
      id: 'move-deal',
      title: 'Move a deal to a stage',
      method: 'POST',
      path: '/events/{eventId}/deals/{dealId}/move',
      access: 'write',
      summary: 'Changes the stage, including Won and Lost.',
      notes: [
        'Moving a package deal to Won reserves its stock and creates deliverables.',
        'Moving it to Lost releases a confirmed package.',
        'Either of those also needs the sponsorship:write permission.'
      ],
      body: [
        revision,
        str('stageId', 'From Get the pipeline.', true),
        str('reasonId', 'Required when the stage is Lost.')
      ],
      example: { body: { revision: 0, stageId: sample.stage } },
      response: dealExample,
      run: async ({ userId, params: { eventId, dealId }, body }) => {
        await write(userId, eventId, 'move', { ...(body as object), id: dealId });
        return findDeal(userId, eventId, dealId);
      }
    },
    {
      id: 'confirm-deal',
      title: 'Confirm a deal’s package',
      method: 'POST',
      path: '/events/{eventId}/deals/{dealId}/confirm',
      access: 'write',
      summary: 'Reserves the proposed package before the deal is won.',
      notes: ['Also needs the sponsorship:write permission.'],
      body: [revision],
      example: { body: { revision: 0 } },
      response: dealExample,
      run: async ({ userId, params: { eventId, dealId }, body }) => {
        await write(userId, eventId, 'confirm', { ...(body as object), id: dealId });
        return findDeal(userId, eventId, dealId);
      }
    },
    {
      id: 'add-deal-note',
      title: 'Add a deal note',
      method: 'POST',
      path: '/events/{eventId}/deals/{dealId}/notes',
      access: 'write',
      status: 201,
      summary: 'Logs a conversation on the deal and on the company history.',
      body: [
        str('channel', 'NOTE, EMAIL, WHATSAPP, CALL, MEETING or OTHER.', true),
        str('summary', 'Up to 4000 characters.', true),
        str('requestId', 'A UUID you generate. A retry with it adds nothing twice.', true)
      ],
      example: {
        body: { channel: 'CALL', summary: 'Wants two booths.', requestId: sample.requestId }
      },
      response: { saved: true },
      run: ({ userId, params, body }) =>
        write(userId, params.eventId, 'note', { ...(body as object), id: params.dealId })
    },
    {
      id: 'upload-deal-file',
      title: 'Attach a file to a deal',
      method: 'POST',
      path: '/events/{eventId}/deals/{dealId}/files',
      access: 'write',
      multipart: true,
      status: 201,
      summary: 'Stores a private file on the deal. A deal holds up to 20.',
      body: [
        file('file', 'PDF, JPEG or PNG, up to 5 MB.', true),
        str('requestId', 'A UUID you generate.', true)
      ],
      response: { saved: true },
      run: ({ userId, params, body }) => {
        const form = body as FormData;
        form.set('id', params.dealId);
        return write(userId, params.eventId, 'upload', form);
      }
    },
    {
      id: 'download-deal-file',
      title: 'Download a deal file',
      method: 'GET',
      path: '/events/{eventId}/deal-files/{fileId}',
      access: 'read',
      summary: 'Returns a file attached to a deal of this event.',
      response: 'The file, with its original name and type.',
      run: ({ userId, params }) =>
        salesOperation(userId, params.eventId, 'download', { id: params.fileId }, false)
    }
  ]
};
