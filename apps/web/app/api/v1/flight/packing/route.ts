export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { packingQuerySchema } from '@izhinga/contracts';
import { getBooking } from '@izhinga/database';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo } from '@/lib/runtime';
import { packingListFor } from '@/lib/trip-extras';

/**
 * FLT-03. The packing list for a stored booking, built from the trip (where the traveller lands, the
 * dates, domestic or international, adults, children, infants) and the published rules, with the
 * destination's typical weather. It does not depend on web check-in consent. For a multi-city trip
 * the list is planned for the first leg's destination.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'flight-packing', 120, 60);
    const parsed = packingQuerySchema.safeParse({
      izhinga_booking_id: new URL(ctx.req.url).searchParams.get('izhinga_booking_id') ?? undefined,
    });
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_REQUEST',
        'Send izhinga_booking_id, the id used when the booking was created.',
      );
    }
    await ensureMongo();
    const booking = await getBooking(parsed.data.izhinga_booking_id);
    if (!booking)
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
    if (booking.bookingStatus === 'cancelled') {
      throw new ApiError(409, 'BOOKING_CANCELLED', 'This booking was cancelled.');
    }
    const list = await packingListFor(booking, true);
    if (!list) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight to plan for.');
    const first = booking.legs[0];
    return ok(
      ctx,
      {
        izhinga_booking_id: booking.bookingId,
        booking_status: booking.bookingStatus ?? 'confirmed',
        planned_for_leg: first?.legNo ?? 1,
        ...list,
        ...(first?.baggage && (first.baggage.checkin || first.baggage.cabin)
          ? { baggage: first.baggage }
          : {}),
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  },
  { crossOrigin: true },
);
