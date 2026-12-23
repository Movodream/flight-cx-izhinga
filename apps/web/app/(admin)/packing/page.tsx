import type { Metadata } from 'next';
import { PackingHub } from './packing-hub';
import { isPackingTab } from './tabs';

export const metadata: Metadata = { title: 'Packing' };

export default async function PackingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  return <PackingHub initialTab={isPackingTab(tab) ? tab : 'lists'} />;
}
