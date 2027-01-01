import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PublicCatalogue from '@/features/tickets/public-catalogue';
import { catalogue } from '@/features/tickets/public';

export const dynamic = 'force-dynamic';

// The title and the page share one read.
const load = cache(catalogue);

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).slug);
  return { title: data ? 'Tickets · ' + data.name : 'Event tickets' };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  return (
    <PublicCatalogue
      slug={slug}
      eventName={data.name}
      timezone={data.timezone}
      items={data.items}
    />
  );
}
