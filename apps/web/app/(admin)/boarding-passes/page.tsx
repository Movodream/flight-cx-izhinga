import type { Metadata } from 'next';
import { BoardingPassesView } from './boarding-passes-view';

export const metadata: Metadata = { title: 'Boarding passes' };

export default function BoardingPassesPage() {
  return <BoardingPassesView />;
}
