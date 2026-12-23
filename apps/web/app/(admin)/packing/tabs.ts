export const PACKING_TABS = ['lists', 'rules', 'bookings', 'simulator'] as const;
export type PackingTab = (typeof PACKING_TABS)[number];

export function isPackingTab(v: string | undefined): v is PackingTab {
  return PACKING_TABS.includes(v as PackingTab);
}
