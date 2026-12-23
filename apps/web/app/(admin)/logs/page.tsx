import type { Metadata } from 'next';
import { ActivityLog } from './activity-log';

export const metadata: Metadata = { title: 'Activity log' };

export default function LogsPage() {
  return <ActivityLog />;
}
