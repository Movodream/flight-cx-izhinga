import type { Metadata } from 'next';
import { CheckinsView } from './checkins-view';

export const metadata: Metadata = { title: 'Web check-in' };

export default function CheckinsPage() {
  return <CheckinsView />;
}
