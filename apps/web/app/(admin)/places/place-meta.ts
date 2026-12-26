import type { PlaceKind } from '@izhinga/contracts';
import { Armchair, Coffee, Landmark, Store, type LucideIcon } from 'lucide-react';

export const KIND_ICON: Record<PlaceKind, LucideIcon> = {
  hotel: Store,
  cafe: Coffee,
  shop: Store,
  poi: Landmark,
  lounge: Armchair,
};

/** A soft tint per kind, behind its icon. */
export const KIND_TINT: Record<PlaceKind, string> = {
  hotel: 'from-primary/15 to-primary/5 text-primary',
  cafe: 'from-warning/25 to-warning/5 text-warning-foreground',
  shop: 'from-destructive/15 to-destructive/5 text-destructive',
  poi: 'from-info/20 to-info/5 text-info',
  lounge: 'from-primary/20 to-brand-blue/10 text-primary',
};

export const STATUS_VARIANT = {
  published: 'success',
  draft: 'warning',
  archived: 'muted',
} as const;

export const fmtDate = (d: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d));
