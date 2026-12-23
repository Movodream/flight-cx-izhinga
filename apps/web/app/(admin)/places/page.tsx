import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { PlacesView } from './places-view';

export const metadata: Metadata = { title: 'Hotels, cafés and places' };

export default function PlacesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
      <PlacesView />
    </Suspense>
  );
}
