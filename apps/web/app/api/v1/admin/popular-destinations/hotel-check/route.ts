export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// A large city (Delhi) takes up to about 25 seconds to search; see the hotels route.
export const maxDuration = 60;

import { hotelCheckSchema, type HotelCheckResult } from '@izhinga/contracts';
import { destinationsOfCity } from '@izhinga/database';
import {
  HotelAuthError,
  HotelSearchError,
  hotelsByDestination,
  rankHotels,
  searchHotels,
} from '@izhinga/hotel-search';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { getHotelSearch } from '@/lib/hotel';
import { hotelForApp } from '@/lib/hotel-output';
import { roomsFor, todayInIndia } from '@/lib/hotel-stay';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo, getLogger } from '@/lib/runtime';

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Lets the team see what the app's hotel call would suggest for a city, or around one destination.
 * It runs the same live search and the same nearest-first ranking. Nothing is stored or cached,
 * and nothing about a booking is involved.
 */
export const POST = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await rateLimit(ctx, 'admin-hotel-check', 10, 60);
  const input = await readJson(ctx.req, hotelCheckSchema);
  const today = todayInIndia(Date.now());
  if (Number.isNaN(Date.parse(`${input.checkIn}T00:00:00Z`)) || input.checkIn < today) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Pick a check-in date from today onwards.', false);
  }
  await ensureMongo();
  const found = await destinationsOfCity(input.country, input.city);
  if (found.destinations.length === 0) {
    throw new ApiError(404, 'NOT_FOUND', 'This city has no destinations.');
  }
  const around = input.destinationId
    ? found.destinations.filter((d) => d.id === input.destinationId)
    : found.destinations;
  if (around.length === 0)
    throw new ApiError(404, 'NOT_FOUND', 'That destination is not in this city.');
  if (!found.hotelCityCode) {
    throw new ApiError(
      422,
      'NO_HOTEL_CITY_CODE',
      `${input.city} has no hotel city code yet. Add it under City settings first.`,
    );
  }
  const hotel = getHotelSearch();
  if (!hotel) {
    throw new ApiError(
      503,
      'HOTELS_UNAVAILABLE',
      'Hotel search is not set up on this server (HOTEL_AUTH_URL, HOTEL_SEARCH_URL).',
      true,
    );
  }
  const checkOut = addDays(input.checkIn, input.nights);
  const rooms = roomsFor(input.adults, input.children, input.infants, input.childAges);
  const started = Date.now();
  let hotels;
  let groups;
  try {
    const token = await hotel.manager.accessToken();
    const raw = await searchHotels(hotel.settings.searchUrl, token, {
      cityCode: found.hotelCityCode,
      checkIn: input.checkIn,
      checkOut,
      rooms,
    });
    hotels = rankHotels(raw, around, input.nights);
    groups = hotelsByDestination(raw, around, input.nights, 10);
  } catch (err) {
    const code =
      err instanceof HotelAuthError || err instanceof HotelSearchError ? err.code : 'ERROR';
    getLogger().warn({ event: 'HOTEL_CHECK_FAILED', requestId: ctx.requestId, code });
    const message =
      code === 'NOT_CONNECTED'
        ? 'Hotel search is not connected yet. Run npm run hotel:connect on the server.'
        : code === 'NEEDS_LOGIN'
          ? 'The hotel search sign-in has ended. Run npm run hotel:connect again with a fresh token.'
          : 'The hotel search did not answer. Try again in a moment.';
    throw new ApiError(503, 'HOTELS_UNAVAILABLE', message, true);
  }
  const result: HotelCheckResult = {
    city: input.city,
    hotelCityCode: found.hotelCityCode,
    around: around.map(({ name, latitude, longitude }) => ({ name, latitude, longitude })),
    stay: {
      check_in: input.checkIn,
      check_out: checkOut,
      nights: input.nights,
      adults: input.adults,
      children: input.children,
      infants: input.infants,
      child_ages: rooms.flatMap((r) => r.childrenAges).filter((a) => a >= 2),
      rooms: rooms.length,
    },
    hotel_count: hotels.length,
    hotels: hotels.map((h) => ({
      hotel_code: h.hotel_code,
      name: h.name,
      star_rating: h.star_rating,
      user_rating: h.user_rating,
      total_reviews: h.total_reviews,
      latitude: h.latitude,
      longitude: h.longitude,
      address: h.address,
      price: h.price,
      near: h.near,
      nearest_km: h.nearest_km,
      score: h.score,
      score_parts: h.score_parts,
    })),
    corridors: groups.map(({ destination, hotels: list }) => ({
      id: destination.id,
      name: destination.name,
      latitude: destination.latitude,
      longitude: destination.longitude,
      hotel_count: list.length,
      hotels: list.map(hotelForApp),
    })),
    took_ms: Date.now() - started,
    fetched_at: new Date().toISOString(),
  };
  return ok(ctx, result, 200, { 'Cache-Control': 'no-store' });
});
