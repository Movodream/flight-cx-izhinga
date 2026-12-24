import type { Metadata } from 'next';
import { TimingPage } from './timing-page';

export const metadata: Metadata = { title: 'Check-in timing' };

export default function CheckinTimingPage() {
  return <TimingPage />;
}
