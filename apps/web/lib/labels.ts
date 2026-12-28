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
  'destination.create': 'Added a popular destination',
  'destination.update': 'Changed a popular destination',
  'destination.delete': 'Deleted a popular destination',
  'destination.import': 'Imported popular destinations from a file',
  'destination.city_airports': 'Changed the settings of a city’s destinations',
  'booking.create': 'The app sent a new booking',
  'booking.update': 'The app changed a booking',
  'booking.cancel': 'The app cancelled a booking',
  'booking.consent': 'The app recorded web check-in consent',
  'api_client.create': 'Created an API key for the app',
  'api_client.revoke': 'Turned off an API key',
  'boarding_pass.app_download': 'The app downloaded a boarding pass',
  'geo_airport.create': 'Added an airport',
  'geo_airport_correction.save': 'Saved an airport correction',
  'geo_airport_correction.delete': 'Removed an airport correction',
  'geo_climate.save': 'Saved climate data',
  'geo_climate.delete': 'Removed climate data',
  'geo_electrical.save': 'Saved plug and voltage data',
  'geo_electrical.delete': 'Removed plug and voltage data',
  'packing_draft.save': 'Saved a packing rules draft',
  'packing_draft.import_legacy': 'Imported the older packing rules',
  'booking.expire': 'Deleted a booking after its trip ended',
  'boarding_pass.delete': 'Deleted a boarding pass',
  'boarding_pass.expire': 'Boarding pass deleted after its retention period',
};

export const actionLabel = (action: string) => ACTION_LABEL[action] ?? action;

const TARGET_LABEL: Record<string, string> = {
  place: 'Place',
  flight_booking: 'Booking',
  checkin_job: 'Check-in',
  boarding_pass: 'Boarding pass',
  checkin_timing: 'Check-in timing',
  packing_item: 'Packing item',
  packing_bundle: 'Packing rules',
  packing_draft: 'Packing draft',
  geo_airport: 'Airport',
  geo_airport_correction: 'Airport fix',
  geo_climate: 'Climate',
  geo_electrical: 'Plugs',
  api_client: 'API key',
  destination: 'Popular destination',
  destination_city: 'Destination city',
  admin_user: 'Team member',
};

/** What an entry was done to, in words: "Place · Cafe Delhi One" or "Booking · FLT100245". */
export function targetLabel(t: { type: string; id: string; name?: string }): string {
  const kind = TARGET_LABEL[t.type] ?? t.type;
  // Only the long database ids are shortened. A booking id is shown in full.
  const what = t.name ?? (/^[a-f\d]{24}$/i.test(t.id) ? `${t.id.slice(0, 8)}…` : t.id);
  return `${kind} · ${what}`;
}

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

export const DESTINATION_LABEL: Record<string, string> = {
  heritage: 'Heritage',
  religious: 'Religious',
  fort_palace: 'Fort or palace',
  museum: 'Museum',
  culture: 'Culture',
  garden_park: 'Garden or park',
  lake: 'Lake',
  beach: 'Beach',
  viewpoint: 'Viewpoint',
  transport: 'Transport (metro, railway…)',
  other: 'Other',
};
