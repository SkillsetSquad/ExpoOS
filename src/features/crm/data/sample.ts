// Made-up records for previewing the CRM screens. Nothing here is stored.

export const stages = [
  { id: 'new', label: 'New', short: 'New', dot: 'bg-stage-new' },
  { id: 'contacted', label: 'Contacted', short: 'Contacted', dot: 'bg-stage-contacted' },
  { id: 'proposal', label: 'Proposal sent', short: 'Proposal', dot: 'bg-stage-proposal' },
  { id: 'negotiating', label: 'Negotiating', short: 'Negotiating', dot: 'bg-stage-negotiating' },
  { id: 'booked', label: 'Booked', short: 'Booked', dot: 'bg-stage-booked' }
] as const;

export type StageId = (typeof stages)[number]['id'];

export const stageIds = stages.map((stage) => stage.id);

export interface Lead {
  id: string;
  company: string;
  contact: string;
  email: string;
  interest: string;
  stage: StageId;
  value: number;
  owner: string;
  /** Days from today until the next follow-up. Negative means it is late. */
  due: number;
  note: string;
}

const lead = (
  id: string,
  company: string,
  contact: string,
  interest: string,
  stage: StageId,
  value: number,
  owner: string,
  due: number,
  note: string
): Lead => ({
  id,
  company,
  contact,
  email: `${contact.split(' ')[0].toLowerCase()}@example.com`,
  interest,
  stage,
  value,
  owner,
  due,
  note
});

export const sampleLeads: Lead[] = [
  lead(
    '1',
    'Northstar Capital',
    'Priya Nair',
    'Title sponsor',
    'negotiating',
    450000,
    'Asha',
    0,
    'Wants the stage banner included in the price.'
  ),
  lead(
    '2',
    'Bluepeak Funding',
    'Karan Mehta',
    'Booth 6×3',
    'proposal',
    180000,
    'Rohan',
    -2,
    'Proposal sent. Finance is reviewing it.'
  ),
  lead(
    '3',
    'Candlewick Labs',
    'Sana Shaikh',
    'Booth 3×3',
    'contacted',
    90000,
    'Meera',
    1,
    'Asked for last-year footfall and a floor plan.'
  ),
  lead(
    '4',
    'Harbour Trade Co',
    'Vikram Rao',
    'Booth 3×3',
    'new',
    90000,
    'Asha',
    0,
    'Filled in the enquiry form.'
  ),
  lead(
    '5',
    'Ledgerline',
    'Neha Kulkarni',
    'Lanyard sponsor',
    'booked',
    125000,
    'Dev',
    6,
    'Advance received. Send artwork specs.'
  ),
  lead(
    '6',
    'Pipstone Academy',
    'Arjun Desai',
    'Stall',
    'contacted',
    45000,
    'Rohan',
    -1,
    'Call back after their team meeting.'
  ),
  lead(
    '7',
    'Quantleaf',
    'Ritika Bose',
    'Booth 6×3',
    'negotiating',
    175000,
    'Meera',
    2,
    'Choosing between two corner spots.'
  ),
  lead(
    '8',
    'Orchid Markets',
    'Farhan Ali',
    'Speaker slot',
    'proposal',
    60000,
    'Dev',
    3,
    'Wants an afternoon slot.'
  ),
  lead(
    '9',
    'Tidewater Prime',
    'Ishita Sen',
    'Title sponsor',
    'new',
    450000,
    'Asha',
    4,
    'Referred by an existing sponsor.'
  ),
  lead(
    '10',
    'Monsoon Metrics',
    'Nikhil Joshi',
    'Stall',
    'booked',
    45000,
    'Rohan',
    9,
    'Paid in full.'
  ),
  lead(
    '11',
    'Kestrel Desk',
    'Ananya Iyer',
    'Booth 3×3',
    'proposal',
    90000,
    'Meera',
    0,
    'Needs a GST invoice before approval.'
  ),
  lead(
    '12',
    'Saffron Signals',
    'Manav Gill',
    'Booth 3×3',
    'contacted',
    90000,
    'Dev',
    5,
    'Interested if two passes are added.'
  )
];

export interface Attendee {
  code: string;
  name: string;
  company: string;
  pass: 'Visitor' | 'Exhibitor' | 'Speaker' | 'VIP';
  checkedInAt: string | null;
}

const attendee = (
  code: string,
  name: string,
  company: string,
  pass: Attendee['pass'],
  checkedInAt: string | null = null
): Attendee => ({ code, name, company, pass, checkedInAt });

export const sampleAttendees: Attendee[] = [
  attendee('EX-1041', 'Aditi Sharma', 'Independent', 'Visitor', '09:12'),
  attendee('EX-1042', 'Arjun Desai', 'Pipstone Academy', 'Exhibitor', '08:47'),
  attendee('EX-1043', 'Bhavesh Patel', 'Independent', 'Visitor'),
  attendee('EX-1044', 'Farhan Ali', 'Orchid Markets', 'Speaker'),
  attendee('EX-1045', 'Ishita Sen', 'Tidewater Prime', 'VIP'),
  attendee('EX-1046', 'Karan Mehta', 'Bluepeak Funding', 'Exhibitor', '08:55'),
  attendee('EX-1047', 'Lakshmi Menon', 'Independent', 'Visitor'),
  attendee('EX-1048', 'Neha Kulkarni', 'Ledgerline', 'Exhibitor'),
  attendee('EX-1049', 'Priya Nair', 'Northstar Capital', 'VIP', '09:30'),
  attendee('EX-1050', 'Rahul Verma', 'Independent', 'Visitor'),
  attendee('EX-1051', 'Sana Shaikh', 'Candlewick Labs', 'Exhibitor'),
  attendee('EX-1052', 'Zoya Khan', 'Independent', 'Visitor')
];

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0
});

export const formatRupees = (value: number) => rupees.format(value);

const shortRupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  notation: 'compact',
  maximumFractionDigits: 1
});

/** For narrow columns, such as ₹5.4L. */
export const formatRupeesShort = (value: number) => shortRupees.format(value);

export function dueLabel(days: number) {
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} late`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}
