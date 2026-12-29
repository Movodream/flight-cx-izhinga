export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// A large city (Delhi) takes up to about 25 seconds to search. We set no limit of our own, so this
// is the longest run the hosting plan allows on every plan; raise it if the plan allows more.
export const maxDuration = 60;

import { hotelsQuerySchema } from '@izhinga/contracts';
import { airportCountriesRef, destinationsForAirport, getBooking } from '@izhinga/database';
import {
  HotelAuthError,
  HotelSearchError,
  hotelsByDestination,
  searchHotels,
  type RawHotel,
} from '@izhinga/hotel-search';
import { ApiError, ok, readQuery, route, type RouteContext } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { getHotelSearch } from '@/lib/hotel';
import { hotelForApp } from '@/lib/hotel-output';
import { hotelStop, linkedHotelCovers, roomsFor, stayFor } from '@/lib/hotel-stay';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo, getLogger } from '@/lib/runtime';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** A second call for the same booking and stay waits for the search already running. Nothing is kept. */
const running = new Map<string, Promise<RawHotel[]>>();

/**
 * FLT-05. The popular destinations of the city the traveller is in, or is heading to, worked out
 * from the stored booking and the time now, each with the hotels near it. Every call searches live:
 * no hotel data is cached or stored. Under a destination the hotels are ranked by a score (distance
 * to that destination first, then the service's quality score, stars, guest rating, facilities and
 * its AI pick), highest first. Tiers and labels are the app's.
 */
export const GET = route(
  async (ctx: RouteContext) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'flight-hotels', 30, 60);
    const q = readQuery(ctx.req, hotelsQuerySchema);
    await ensureMongo();
    const booking = await getBooking(q.izhinga_booking_id);
    if (!booking)
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
    if (booking.bookingStatus === 'cancelled') {
      throw new ApiError(409, 'BOOKING_CANCELLED', 'This booking was cancelled.');
    }
    const now = Date.now();
    const codes = [
      ...new Set(booking.legs.flatMap((l) => l.segments.flatMap((s) => [s.from, s.to]))),
    ];
    const countries = await airportCountriesRef(codes);
    const stop = hotelStop(booking.legs, now, (c) => countries.get(c.toUpperCase()));
    if (!stop) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight.');

    const base = {
      izhinga_booking_id: booking.bookingId,
      booking_status: booking.bookingStatus ?? 'confirmed',
      city: {
        airport_code: stop.iata,
        reason: stop.reason,
        ...(stop.afterLegNo ? { after_leg_no: stop.afterLegNo } : {}),
      },
    };
    const empty = (reason: string, extra: Record<string, unknown> = {}) =>
      ok(
        ctx,
        {
          ...base,
          suppressed: null,
          hotel_count: 0,
          destinations: [],
          empty_reason: reason,
          ...extra,
        },
        200,
        NO_STORE,
      );

    // Only India for now.
    if (countries.get(stop.iata.toUpperCase()) !== 'IN') return empty('not_supported_yet');
    if (stop.homeBound) return empty('returning_home');

    const found = await destinationsForAirport(stop.iata);
    if (!found.city || found.destinations.length === 0) return empty('no_destinations');
    // city_code is the hotel city code used for the search; left out when the city has none yet.
    const city = {
      name: found.city,
      ...(found.hotelCityCode ? { city_code: found.hotelCityCode } : {}),
      ...base.city,
    };
    // The destinations are still listed when no hotels are offered, so the app can show them.
    const listedOnly = found.destinations.map((d) => ({
      id: d.id,
      name: d.name,
      category: d.category,
      latitude: d.latitude,
      longitude: d.longitude,
      hotel_count: 0,
      hotels: [],
    }));
    if (!found.hotelCityCode) {
      return empty('no_hotel_city_code', { city, destinations: listedOnly });
    }

    const stay = stayFor(stop, now);
    if (linkedHotelCovers(booking.linkedHotel, found.city, stay)) {
      return ok(
        ctx,
        {
          ...base,
          city,
          stay,
          suppressed: { reason: 'linked_hotel' },
          hotel_count: 0,
          destinations: listedOnly,
        },
        200,
        NO_STORE,
      );
    }

    const hotel = getHotelSearch();
    if (!hotel) {
      throw new ApiError(
        503,
        'HOTELS_UNAVAILABLE',
        'Hotel suggestions are not available right now.',
        true,
      );
    }
    const first = booking.legs[0];
    const rooms = roomsFor(first?.adults ?? 1, first?.children ?? 0, first?.infants ?? 0);
    const key = `${booking.bookingId}|${found.hotelCityCode}|${stay.check_in}|${stay.check_out}`;
    let search = running.get(key);
    if (!search) {
      search = (async () => {
        const token = await hotel.manager.accessToken();
        return searchHotels(hotel.settings.searchUrl, token, {
          cityCode: found.hotelCityCode!,
          checkIn: stay.check_in,
          checkOut: stay.check_out,
          rooms,
        });
      })().finally(() => running.delete(key));
      running.set(key, search);
    }
    let raw: RawHotel[];
    try {
      raw = await search;
    } catch (err) {
      // Only a short code is logged: no booking, name, token or hotel data.
      getLogger().warn({
        event: 'HOTEL_SEARCH_FAILED',
        requestId: ctx.requestId,
        code: err instanceof HotelAuthError || err instanceof HotelSearchError ? err.code : 'ERROR',
      });
      throw new ApiError(
        503,
        'HOTELS_UNAVAILABLE',
        'Hotel suggestions are not available right now.',
        true,
      );
    }
    const groups = hotelsByDestination(raw, found.destinations, stay.nights, q.per_destination);
    const destinations = groups.map(({ destination, hotels }) => ({
      id: destination.id,
      name: destination.name,
      category: destination.category,
      latitude: destination.latitude,
      longitude: destination.longitude,
      hotel_count: hotels.length,
      hotels: hotels.map(hotelForApp),
    }));
    // A hotel near several destinations is listed under each, so the total counts it once.
    const unique = new Set(groups.flatMap((g) => g.hotels.map((h) => h.hotel_code)));
    return ok(
      ctx,
      {
        ...base,
        city,
        stay,
        suppressed: null,
        hotel_count: unique.size,
        destinations,
        source: { name: 'iZhinga hotel search', fetched_at: new Date().toISOString() },
      },
      200,
      NO_STORE,
    );
  },
  { crossOrigin: true },
);
