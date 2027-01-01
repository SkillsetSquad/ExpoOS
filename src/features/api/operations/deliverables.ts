import 'server-only';
import { changeDelivery, downloadEvidence, listDeliveries } from '@/features/deliverables/service';
import { int, file, revision, sample, str, type Group, type Param } from '../define';

const deliverableExample = {
  id: sample.deliverable,
  assignmentId: sample.agreement,
  position: 0,
  label: 'Stage banner',
  unit: 'banners',
  department: 'Design',
  ownerId: sample.member,
  revision: 0,
  status: 'PENDING',
  approval: 'NOT_SUBMITTED',
  companyId: sample.company,
  companyName: 'Acme Markets',
  packageName: 'Gold sponsor',
  dealName: null,
  reference: 'M5AGR001',
  ownerName: 'Priya Shah',
  deadline: '2027-02-26',
  overdue: false,
  quantity: 2,
  completed: 0,
  needsSetup: false,
  frozen: false,
  attachments: [{ id: sample.file, name: 'banner.jpg' }],
  history: [{ actor: 'Priya Shah', message: 'Created from confirmed package', at: sample.time }]
};

const action = (
  id: string,
  title: string,
  name: string,
  verb: string,
  summary: string,
  body: Param[],
  example: Record<string, unknown>
): Group['operations'][number] => ({
  id,
  title,
  method: 'POST',
  path: '/events/{eventId}/deliverables/{deliverableId}/' + name,
  access: 'write',
  summary,
  body: [revision, ...body],
  example: { body: { revision: 0, ...example } },
  response: { saved: true },
  errors: [[409, 'The deliverable changed, is locked in review, or its agreement is closed.']],
  run: ({ userId, params, body }) =>
    changeDelivery(userId, params.eventId, {
      ...(body as object),
      id: params.deliverableId,
      action: verb
    })
});

export const deliverableGroup: Group = {
  id: 'deliverables',
  title: 'Deliverables',
  description: 'What each sponsor is owed, who is doing it, evidence and approval.',
  resource: 'deliverables',
  operations: [
    {
      id: 'list-deliverables',
      title: 'List deliverables',
      method: 'GET',
      path: '/events/{eventId}/deliverables',
      access: 'read',
      summary: 'Returns the event’s deliverables by deadline.',
      query: [str('companyId', 'Only this company.')],
      response: { today: '2027-01-15', items: [deliverableExample] },
      run: async ({ userId, params, query }) => {
        const { today, items } = await listDeliveries(userId, params.eventId, query.companyId);
        return { today, items: items.map(({ canEdit: _, ...item }) => item) };
      }
    },
    action(
      'assign-deliverable',
      'Assign a deliverable',
      'assign',
      'assign',
      'Sets who does the work and by when.',
      [
        str('department', 'Up to 160 characters.', true),
        str('ownerId', 'A team member ID.', true),
        str('deadline', 'YYYY-MM-DD.', true)
      ],
      { department: 'Design', ownerId: sample.member, deadline: '2027-02-26' }
    ),
    action(
      'update-progress',
      'Update deliverable progress',
      'progress',
      'progress',
      'Records how much is done.',
      [
        int('completed', 'Quantity delivered so far.', true),
        str(
          'status',
          'PENDING, IN_PROGRESS, CONFIRMED or COMPLETED. COMPLETED needs the full quantity.',
          true
        )
      ],
      { completed: 2, status: 'COMPLETED' }
    ),
    action(
      'submit-deliverable',
      'Submit a deliverable for review',
      'submit',
      'submit',
      'Sends completed work for approval and locks it.',
      [],
      {}
    ),
    action(
      'approve-deliverable',
      'Approve a deliverable',
      'approve',
      'approve',
      'Accepts work that is in review.',
      [str('note', 'Up to 2000 characters.')],
      { note: 'Looks good.' }
    ),
    action(
      'request-changes',
      'Request changes',
      'request-changes',
      'reject',
      'Returns work to its owner with a reason.',
      [str('note', 'What needs changing.', true)],
      { note: 'Use the new logo.' }
    ),
    {
      id: 'upload-evidence',
      title: 'Upload evidence',
      method: 'POST',
      path: '/events/{eventId}/deliverables/{deliverableId}/files',
      access: 'write',
      multipart: true,
      status: 201,
      summary: 'Attaches a private file as proof of delivery. Up to 20 per deliverable.',
      body: [
        file('file', 'PDF, JPEG or PNG, up to 5 MB.', true),
        str('requestId', 'A UUID you generate.', true),
        revision
      ],
      response: { saved: true },
      run: ({ userId, params, body }) => {
        const form = body as FormData;
        form.set('id', params.deliverableId);
        form.set('action', 'upload');
        return changeDelivery(userId, params.eventId, form);
      }
    },
    {
      id: 'download-evidence',
      title: 'Download evidence',
      method: 'GET',
      path: '/events/{eventId}/deliverable-files/{fileId}',
      access: 'read',
      summary: 'Returns an evidence file of this event.',
      response: 'The file, with its original name and type.',
      run: ({ userId, params }) => downloadEvidence(userId, params.eventId, params.fileId)
    }
  ]
};
