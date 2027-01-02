import 'server-only';
import { sample, type Group, type Operation } from '../define';

const notRouted = async () => {
  throw new Error('Served by /api/public, not by the keyed API.');
};

const shared = { method: 'GET', access: 'read', reach: 'any', run: notRouted } as const;

const operations: Operation[] = [
  {
    ...shared,
    id: 'get-public-event',
    title: 'Get a published event',
    path: '/api/public/events/{slug}',
    summary: 'Returns the public profile of a published, live, completed or cancelled event.',
    notes: [
      'No key. Safe to call from a browser on any site.',
      'Draft and planning events return 404.'
    ],
    response: {
      name: 'Funded Expo 2027',
      slug: 'funded-expo-2027',
      status: 'PUBLISHED',
      country: 'United Arab Emirates',
      city: 'Dubai',
      venue: 'World Trade Centre',
      startDate: '2027-03-12',
      endDate: '2027-03-13',
      timezone: 'Asia/Dubai',
      currency: 'USD',
      logoUrl: 'https://expo.example.com/api/public/events/funded-expo-2027/logo',
      bannerUrl: null
    }
  },
  {
    ...shared,
    id: 'list-public-tickets',
    title: 'List public tickets',
    path: '/api/public/events/{slug}/tickets',
    summary: 'Returns the tickets on public sale for a published or live event.',
    notes: [
      'No key. Safe to call from a browser on any site.',
      'Only ticket types with public visibility that are open or paused are listed.'
    ],
    response: {
      name: 'Funded Expo 2027',
      timezone: 'Asia/Dubai',
      items: [
        {
          id: sample.ticketType,
          name: 'Visitor pass',
          description: 'Entry to the exhibition floor.',
          colour: '#0b686e',
          pricing: 'PAID',
          currency: 'USD',
          price: '50',
          taxMode: 'EXCLUSIVE',
          taxLabel: 'VAT',
          taxRate: '5',
          status: 'AVAILABLE',
          checkout: false,
          category: 'Visitors',
          benefits: 'Both days.',
          terms: '',
          cancellationPolicy: '',
          validFrom: '2027-03-12',
          validThrough: '2027-03-13',
          salesStart: sample.time
        }
      ]
    }
  },
  {
    ...shared,
    id: 'get-public-image',
    title: 'Download a published event image',
    path: '/api/public/events/{slug}/{kind}',
    summary: 'Returns the logo or banner of a public event.',
    notes: ['{kind} is logo or banner. No key.'],
    response: 'The image as image/webp.'
  }
];

/** Documented here, and served by its own routes under /api/public. */
export const publicGroup: Group = {
  id: 'public-website',
  title: 'Public website',
  description: 'What your event website can read without a key.',
  operations
};
