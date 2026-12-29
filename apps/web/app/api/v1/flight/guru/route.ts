export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { packingQuerySchema } from '@izhinga/contracts';
import { airportCountriesRef, getBooking } from '@izhinga/database';
import { z } from 'zod';
import { ApiError, ok, readQuery, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { currentAirport } from '@/lib/current-airport';
import { localGuruFor } from '@/lib/local-guru';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo } from '@/lib/runtime';

const querySchema = packingQuerySchema.extend({
  type: z.enum(['all', 'cafe', 'shop', 'place', 'lounge']).default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** Cafes serving any of these cuisines: ids or names, comma-separated. */
  cuisine: z.string().trim().min(1).max(300).optional(),
  /** Shops selling any of these categories: ids or names, comma-separated. */
  shop_category: z.string().trim().min(1).max(300).optional(),
});

/**
 * FLT-04. Local Guru content for the airport where the customer is now, worked out from the booking:
 * the origin until a flight has landed, then the airport of the latest landing (destination,
 * connecting stop, or home after a return). The app never names the airport.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'flight-guru', 120, 60);
    const q = readQuery(ctx.req, querySchema);
    await ensureMongo();
    const booking = await getBooking(q.izhinga_booking_id);
    if (!booking)
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
    if (booking.bookingStatus === 'cancelled') {
      throw new ApiError(409, 'BOOKING_CANCELLED', 'This booking was cancelled.');
    }
    const codes = [
      ...new Set(booking.legs.flatMap((l) => l.segments.flatMap((s) => [s.from, s.to]))),
    ];
    const countries = await airportCountriesRef(codes);
    const here = currentAirport(booking.legs, Date.now(), (c) => countries.get(c.toUpperCase()));
    if (!here) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight.');
    const body = await localGuruFor(here.iata, q.type, q.limit, q.cuisine, q.shop_category);
    if (!body) throw new ApiError(404, 'AIRPORT_NOT_FOUND', 'This airport is not in our data yet.');
    return ok(
      ctx,
      {
        izhinga_booking_id: booking.bookingId,
        current_airport: here.iata,
        reason: here.reason,
        ...(here.afterLegNo ? { after_leg_no: here.afterLegNo } : {}),
        ...body,
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  },
  { crossOrigin: true },
);
