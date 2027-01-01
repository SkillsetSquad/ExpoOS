import Image from 'next/image';
import { cn } from '@/lib/utils';
import type { Person } from './api';

/** The photo, or the initials of someone without one. */
export function PersonPhoto({ person, className }: { person: Person; className?: string }) {
  const circle = cn('size-9 shrink-0 rounded-full', className);
  if (person.photo)
    return (
      <Image
        unoptimized
        width={80}
        height={80}
        src={person.photo}
        alt=''
        className={cn(circle, 'object-cover')}
      />
    );
  return (
    <span className={cn(circle, 'bg-muted text-muted-foreground flex items-center justify-center')}>
      {person.firstName[0]}
      {person.lastName[0]}
    </span>
  );
}
