import Image from 'next/image';
import { Icons } from '@/components/icons';
import { cn } from '@/lib/utils';

const sizes = {
  /** Table rows. */
  sm: { px: 32, frame: 'size-8 rounded-md border', icon: 'size-4' },
  /** List cards. */
  md: { px: 40, frame: 'size-10 rounded-md border', icon: 'size-4' },
  /** Sheet headings, where an uploaded logo has no frame of its own. */
  sheet: { px: 40, frame: 'size-10 rounded-md', icon: 'size-5' },
  /** The company profile. */
  lg: { px: 80, frame: 'size-20 rounded-xl border', icon: 'size-8' }
};

/** A company's logo, or a building where it has none. */
export function CompanyLogo({
  url,
  size = 'sm',
  alt = '',
  busy = false
}: {
  url: string | null;
  size?: keyof typeof sizes;
  alt?: string;
  /** Shows a spinner while the logo is being replaced. */
  busy?: boolean;
}) {
  const { px, frame, icon } = sizes[size];
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden',
        frame,
        (size !== 'sheet' || !url) && 'bg-muted'
      )}
    >
      {busy ? (
        <Icons.spinner aria-hidden className='text-muted-foreground size-5 animate-spin' />
      ) : url ? (
        // Unoptimized: the image route needs the visitor's own session.
        <Image
          unoptimized
          src={url}
          alt={alt}
          width={px}
          height={px}
          className={cn('size-full object-contain', size === 'lg' && 'p-1')}
        />
      ) : (
        <Icons.building aria-hidden className={cn('text-muted-foreground', icon)} />
      )}
    </span>
  );
}
