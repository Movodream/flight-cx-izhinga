import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { DestinationsView } from './destinations-view';

export const metadata: Metadata = { title: 'Popular destinations' };

export default function DestinationsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <DestinationsView />
    </Suspense>
  );
}
