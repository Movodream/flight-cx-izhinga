export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getTripStatus } from '@izhinga/database';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo } from '@/lib/runtime';
import { hotelsFor } from '@/lib/trip-extras';

/**
 * Hotels in our system for the destination of a stored booking. No consent is needed and nothing
 * is sent to the customer: the app asks, and shows what comes back. The same list is part of
 * `GET /trips/{id}`.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'trips-hotels', 120, 60);
    const bookingId = ctx.params.bookingId ?? '';
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(bookingId)) {
      throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    }
    await ensureMongo();
    const found = await getTripStatus(bookingId);
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const hotels = await hotelsFor(found.booking);
    if (!hotels) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight.');
    return ok(ctx, { izhinga_booking_id: found.booking.bookingId, ...hotels }, 200, {
      'Cache-Control': 'no-store',
    });
  },
  { crossOrigin: true },
);
