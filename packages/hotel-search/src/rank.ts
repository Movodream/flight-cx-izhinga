import type { RawHotel } from './search';

export interface Destination {
  name: string;
  latitude: number;
  longitude: number;
}

export interface RankedHotel {
  hotel_code: string;
  name: string;
  star_rating: number | null;
  user_rating: number | null;
  total_reviews: number;
  latitude: number;
  longitude: number;
  address: string;
  images: string[];
  facilities: string[];
  check_in_time?: string;
  check_out_time?: string;
  price: {
    currency: string;
    total_fare: number;
    per_night: number;
    meal?: string;
    /** The hotel's local time. Absent when the cheapest room has no free-cancellation window. */
    free_cancellation_until?: string;
  };
  /** The hotel's closest popular destinations, nearest first. */
  near: Array<{ destination: string; km: number }>;
  /** Distance to the nearest popular destination. */
  nearest_km: number;
  /** 0 to 100. The ranking key: how close, and how good the hotel looks. See RANK_WEIGHTS. */
  score: number;
  score_parts: ScoreParts;
}

/** Points each signal can add. They sum to 100. Change them here to tune the ranking. */
export const RANK_WEIGHTS = {
  /** Closeness to the nearest popular destination (0 km = full, 5 km = nothing). */
  nearest: 45,
  /** Share of the city's popular destinations within 2 km (at most 5 count). */
  coverage: 10,
  /** The hotel search's own standard quality score. It blends guest rating, review trust, amenities, class, flexibility, value and brand. */
  quality: 20,
  stars: 10,
  /** Guest rating, trusted more as reviews grow. Most hotels have none, so it is worth little. */
  guests: 5,
  /** Wi-Fi, parking, air conditioning, restaurant, room service, pool. */
  facilities: 5,
  /** The hotel search's own AI pick. */
  pick: 5,
} as const;

export type ScoreParts = Record<keyof typeof RANK_WEIGHTS, number>;
const AMENITIES = ['wifi', 'parking', 'ac', 'restaurant', 'roomService', 'pool'];
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const MAX_KM = 5;
export const MAX_HOTELS = 50;
const IMAGES = 5;
const FACILITIES = 15;

const STARS: Record<string, number> = {
  OneStar: 1,
  TwoStar: 2,
  ThreeStar: 3,
  FourStar: 4,
  FiveStar: 5,
};

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** "21-12-2026 00:00:00" (day-month-year, the hotel's local time) as "2026-12-21T00:00:00". */
function localIso(value: string | undefined): string | undefined {
  const m = value ? /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value) : null;
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}` : undefined;
}

/**
 * The hotels near the city's popular destinations, best score first (see RANK_WEIGHTS: distance
 * counts most, then quality signals). Hotels with no price or no position are left out, and so are
 * those further than MAX_KM from every destination. At most MAX_HOTELS are returned.
 */
export function rankHotels(
  raw: RawHotel[],
  destinations: Destination[],
  nights: number,
  options: { focus?: Destination; limit?: number } = {},
): RankedHotel[] {
  const { focus, limit = MAX_HOTELS } = options;
  if (destinations.length === 0) return [];
  const ranked: RankedHotel[] = [];
  for (const h of raw) {
    const lat = Number(h.latitude);
    const lon = Number(h.longitude);
    if (!h.hotelCode || !h.hotelName || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat === 0 && lon === 0) continue;
    const priced = (h.rooms ?? []).filter(
      (r) => typeof r.totalFare === 'number' && r.totalFare > 0,
    );
    if (priced.length === 0) continue;
    const room = priced.reduce((a, b) => (b.totalFare! < a.totalFare! ? b : a));
    const distances = destinations
      .map((d) => ({
        destination: d.name,
        km: haversineKm(lat, lon, d.latitude, d.longitude),
      }))
      .sort((a, b) => a.km - b.km);
    // With a focus destination the hotel is judged by its distance to that one place.
    const nearest = focus
      ? { destination: focus.name, km: haversineKm(lat, lon, focus.latitude, focus.longitude) }
      : distances[0]!;
    if (nearest.km > MAX_KM) continue;
    const charge = (room.cancelPolicies ?? []).find((p) => (p.CancellationCharge ?? 0) > 0);
    const until = localIso(charge?.FromDate);
    const total = round2(room.totalFare!);
    const rating = h.userRating === null || h.userRating === undefined ? NaN : Number(h.userRating);
    const reviews = h.totalReviews ?? 0;
    const stars = STARS[h.starRating ?? ''] ?? h.filterMeta?.starNumeric ?? 0;
    const within2 = distances.filter((d) => d.km <= 2).length;
    const amenities = h.filterMeta?.amenitiesNormalized ?? {};
    const parts: ScoreParts = {
      nearest: RANK_WEIGHTS.nearest * clamp01(1 - nearest.km / MAX_KM),
      coverage:
        RANK_WEIGHTS.coverage *
        clamp01(Math.min(within2, 5) / Math.max(1, Math.min(5, destinations.length))),
      quality: RANK_WEIGHTS.quality * clamp01((h.scoring?.md_score ?? 0) / 100),
      stars: RANK_WEIGHTS.stars * clamp01(stars / 5),
      guests:
        Number.isFinite(rating) && rating > 0
          ? RANK_WEIGHTS.guests * clamp01(rating / 5) * (reviews / (reviews + 20))
          : 0,
      facilities:
        (RANK_WEIGHTS.facilities * AMENITIES.filter((a) => amenities[a] === true).length) /
        AMENITIES.length,
      pick: h.ai_recommended === true ? RANK_WEIGHTS.pick : 0,
    };
    const roundedParts = Object.fromEntries(
      Object.entries(parts).map(([k, v]) => [k, round1(v)]),
    ) as ScoreParts;
    const score = round1(Object.values(parts).reduce((a, b) => a + b, 0));
    ranked.push({
      hotel_code: h.hotelCode,
      name: h.hotelName.trim(),
      star_rating: STARS[h.starRating ?? ''] ?? null,
      user_rating: Number.isFinite(rating) && rating > 0 ? rating : null,
      total_reviews: reviews,
      latitude: lat,
      longitude: lon,
      address: (h.address ?? '').trim(),
      images: (h.images ?? []).slice(0, IMAGES),
      facilities: (h.facilities ?? []).slice(0, FACILITIES),
      ...(h.checkinTime ? { check_in_time: h.checkinTime.slice(0, 5) } : {}),
      ...(h.checkoutTime ? { check_out_time: h.checkoutTime.slice(0, 5) } : {}),
      price: {
        currency: h.currency ?? 'INR',
        total_fare: total,
        per_night: round2(total / Math.max(1, nights)),
        ...(room.mealType ? { meal: room.mealType } : {}),
        ...(until ? { free_cancellation_until: until } : {}),
      },
      near: distances.slice(0, 3).map((d) => ({ destination: d.destination, km: round1(d.km) })),
      nearest_km: round1(nearest.km),
      score,
      score_parts: roundedParts,
    });
  }
  // Best score first. Equal scores: the nearer, then the cheaper hotel.
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      a.nearest_km - b.nearest_km ||
      a.price.total_fare - b.price.total_fare ||
      a.hotel_code.localeCompare(b.hotel_code),
  );
  return ranked.slice(0, limit);
}

/**
 * The hotels near each popular destination, one list per destination in the team's order. A hotel
 * near several destinations is listed under each. Inside a list the hotels are ranked as in
 * rankHotels, with the distance measured to that destination.
 */
export function hotelsByDestination<D extends Destination>(
  raw: RawHotel[],
  destinations: D[],
  nights: number,
  perDestination: number,
): Array<{ destination: D; hotels: RankedHotel[] }> {
  return destinations.map((destination) => ({
    destination,
    hotels: rankHotels(raw, destinations, nights, { focus: destination, limit: perDestination }),
  }));
}
