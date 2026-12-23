'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PackingView } from './packing-view';
import { isPackingTab, type PackingTab } from './tabs';
import { BookingsView } from './bookings/bookings-view';
import { MastersView } from './rules/masters-view';
import { SimulatorView } from './simulator/simulator-view';

/**
 * Everything about packing in one place. Only the open tab is mounted, so a tab loads its data
 * when you open it, not all four at once. The tab is kept in the address so it can be shared and
 * survives a refresh.
 */
export function PackingHub({ initialTab }: { initialTab: PackingTab }) {
  const [tab, setTab] = useState<PackingTab>(initialTab);

  function change(next: string) {
    if (!isPackingTab(next)) return;
    setTab(next);
    window.history.replaceState(null, '', `/packing?tab=${next}`);
  }

  return (
    <Tabs value={tab} onValueChange={change} className="gap-4">
      <TabsList className="self-start" aria-label="Packing sections">
        <TabsTrigger value="lists">Lists</TabsTrigger>
        <TabsTrigger value="rules">Rules</TabsTrigger>
        <TabsTrigger value="bookings">Booking lists</TabsTrigger>
        <TabsTrigger value="simulator">Simulator</TabsTrigger>
      </TabsList>
      <TabsContent value="lists">
        <PackingView />
      </TabsContent>
      <TabsContent value="rules">
        <MastersView />
      </TabsContent>
      <TabsContent value="bookings">
        <BookingsView />
      </TabsContent>
      <TabsContent value="simulator">
        <SimulatorView />
      </TabsContent>
    </Tabs>
  );
}
