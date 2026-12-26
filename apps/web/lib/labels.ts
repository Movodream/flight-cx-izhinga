import type {
  CheckinStatus,
  PackingProfile,
  PackingRoute,
  PlaceKind,
  PlaceStatus,
  PriceTier,
} from '@izhinga/contracts';

/** A readable name for a leg: ONWARD, RETURN, or LEG_3 and up on a multi-city trip. */
export function legName(journeyLeg: string): string {
  if (journeyLeg === 'ONWARD') return 'Onward leg';
  if (journeyLeg === 'RETURN') return 'Return leg';
  const n = /^LEG_(\d+)$/.exec(journeyLeg)?.[1];
  return n ? `Leg ${n}` : journeyLeg;
}

export const KIND_LABEL: Record<PlaceKind, string> = {
  hotel: 'Hotel',
  cafe: 'Café',
  shop: 'Shop',
  poi: 'Place of interest',
  lounge: 'Lounge',
};

export const KIND_LABEL_PLURAL: Record<PlaceKind, string> = {
  hotel: 'Hotels',
  cafe: 'Cafés',
  shop: 'Shops',
  poi: 'Places of interest',
  lounge: 'Lounges',
};

export const STATUS_LABEL: Record<PlaceStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
};

export const TIER_LABEL: Record<PriceTier, string> = {
  budget: 'Budget',
  balanced: 'Balanced',
  premium: 'Premium',
};

export const PROFILE_LABEL: Record<PackingProfile, string> = {
  shared: 'Everyone',
  adult: 'Adults',
  child: 'Children and infants',
  senior: 'Seniors and assisted travel',
  international: 'International trips',
};

export const ROUTE_LABEL: Record<PackingRoute, string> = {
  any: 'Any trip',
  domestic: 'Domestic only',
  international: 'International only',
};

export const CHECKIN_STATUS_LABEL: Record<CheckinStatus, string> = {
  waiting: 'Waiting for the team',
  completed: 'Checked in',
  cancelled: 'Cancelled',
};

export const CHECKIN_STATUS_VARIANT = {
  waiting: 'warning',
  completed: 'success',
  cancelled: 'muted',
} as const satisfies Record<CheckinStatus, string>;

const ACTION_LABEL: Record<string, string> = {
  'admin.login': 'Signed in',
  'admin.logout': 'Signed out',
  'place.create': 'Added a place',
  'place.update': 'Changed a place',
  'place.image_add': 'Added a photo to a place',
  'place.delete': 'Deleted a place',
  'place.image_remove': 'Removed a photo from a place',
  'packing_item.create': 'Added a packing item',
  'packing_item.update': 'Changed a packing item',
  'checkin.create': 'Queued a web check-in',
  'checkin.cancel': 'Cancelled a web check-in',
  'boarding_pass.download': 'Downloaded a boarding pass',
  'boarding_pass.view': 'Viewed a boarding pass',
  'checkin.reveal': 'Viewed booking details to check a customer in by hand',
  'checkin.manual_complete': 'Finished a check-in by hand',
  'checkin.mark_done': 'Marked a web check-in as done',
  'checkin.reopen': 'Marked a web check-in as not done',
  'checkin.update': 'Edited a web check-in',
  'checkin.delete': 'Deleted a web check-in',
  'checkin_timing.create': 'Added an airline to the check-in timing list',
  'checkin_timing.update': 'Changed an airline’s check-in timing',
  'checkin_timing.delete': 'Removed an airline’s saved check-in timing',
  'booking.expire': 'Deleted a booking after its trip ended',
  'boarding_pass.delete': 'Deleted a boarding pass',
  'boarding_pass.expire': 'Boarding pass deleted after its retention period',
};

export const actionLabel = (action: string) => ACTION_LABEL[action] ?? action;

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

export const formatFileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
