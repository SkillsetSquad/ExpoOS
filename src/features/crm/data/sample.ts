// Check-in preview only.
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
