import Image from 'next/image';
import { dateRange, placeName, type EventStatus } from '../event-types';
import { EventLogo, StatusBadge } from './event-badges';
import type { EventImageUrls } from './event-images';

/** How the event reads with the values currently in the form. */
export function EventPreview({
  name,
  status,
  startDate,
  endDate,
  venue,
  city,
  country,
  images
}: {
  name: string;
  status: EventStatus;
  startDate: string;
  endDate: string;
  venue: string;
  city: string;
  country: string;
  images: EventImageUrls;
}) {
  const dates = dateRange(startDate || null, endDate || null);
  const place = placeName(venue, city, country);
  return (
    <aside className='bg-card overflow-hidden rounded-xl border lg:sticky lg:top-4'>
      <div className='bg-muted h-28'>
        {images.banner && (
          <Image
            unoptimized
            src={images.banner}
            alt=''
            width={320}
            height={112}
            className='size-full object-cover'
          />
        )}
      </div>
      <div className='space-y-2 p-4'>
        <EventLogo
          url={images.logo}
          name={name || 'E'}
          className='border-card relative -mt-11 size-14 border-2 text-xl'
        />
        <p className='leading-snug font-semibold break-words'>{name || 'Event name'}</p>
        <StatusBadge status={status} />
        {dates && <p className='text-muted-foreground text-xs'>{dates}</p>}
        {place && <p className='text-muted-foreground text-xs'>{place}</p>}
      </div>
    </aside>
  );
}
