import type { Stage } from './api';
export const salesDefaults = {
  stages: {
    create: [
      'New Lead',
      'Contacted',
      'Interested',
      'Proposal Sent',
      'Negotiation',
      'Contract Signed',
      'Closed Won',
      'Closed Lost'
    ].map((name, position): Omit<Stage, 'id'> & { position: number } => ({
      name,
      position,
      outcome: position === 6 ? 'WON' : position === 7 ? 'LOST' : 'OPEN'
    }))
  },
  reasons: {
    create: [
      'Budget constraints',
      'Competitor selected',
      'Pricing disagreement',
      'No response',
      'Event postponed',
      'No longer interested',
      'Other'
    ].map((name, position) => ({ name, position }))
  }
};
