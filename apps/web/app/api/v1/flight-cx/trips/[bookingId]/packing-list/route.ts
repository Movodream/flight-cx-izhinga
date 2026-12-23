export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getTripStatus } from '@izhinga/database';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo } from '@/lib/runtime';
import { packingListFor } from '@/lib/trip-extras';

/**
 * The packing list for a stored booking. It is built from the booking (where the traveller lands,
 * the dates, domestic or international, how many adults, children and infants) and the published
 * rules, with the destination's typical weather. It does not depend on web check-in consent.
 * The same list is part of `GET /trips/{id}`.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'trips-packing', 120, 60);
    const bookingId = ctx.params.bookingId ?? '';
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(bookingId)) {
      throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    }
    await ensureMongo();
    const found = await getTripStatus(bookingId);
    if (!found) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const list = await packingListFor(found.booking);
    if (!list) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight to plan for.');
    return ok(ctx, { izhinga_booking_id: found.booking.bookingId, ...list }, 200, {
      'Cache-Control': 'no-store',
    });
  },
  { crossOrigin: true },
);
