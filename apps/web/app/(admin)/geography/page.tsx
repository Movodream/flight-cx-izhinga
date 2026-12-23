import type { Metadata } from 'next';
import { GeographyView } from './geography-view';

export const metadata: Metadata = { title: 'Places and climate data' };

export default function GeographyPage() {
  return <GeographyView />;
}
