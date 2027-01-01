'use client';

import { useEffect, useState } from 'react';
import { ticketRequest } from './api';
import { message } from './ui-shared';

export type Person = { id: string; name: string; registered: boolean };

/** Attendees matching what is typed. With `onlyId`, an empty search returns just that person. */
export function useAttendeeSearch(eventId: string, enabled: boolean, onlyId?: string) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timer = setTimeout(async () => {
      const filter = !query && onlyId ? '&attendeeId=' + encodeURIComponent(onlyId) : '';
      try {
        const found = await ticketRequest<{ items: Person[] }>(
          eventId,
          'people?q=' + encodeURIComponent(query) + filter
        );
        if (!active) return;
        setPeople(found.items);
        setError('');
      } catch (err) {
        if (active) setError(message(err, 'Could not search attendees.'));
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [eventId, enabled, query, onlyId]);

  return { people, setQuery, error };
}
