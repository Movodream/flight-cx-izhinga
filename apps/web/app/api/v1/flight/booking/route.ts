export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  bookingIntakeSchema,
  IntakeProblem,
  normalizeTrip,
  type NormalizedTrip,
} from '@izhinga/contracts';
import { cancelFlightBooking, NotFoundError, storeFlightBooking } from '@izhinga/database';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { checkinEligible, indiaToday, toIntakeLegs } from '@/lib/booking-intake';
import { releaseTrackedFlights, trackBookingFlights } from '@/lib/flight-tracking';
import { rateLimit } from '@/lib/rate-limit';
import { getDataKey } from '@/lib/runtime';

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * FLT-01. The booking backend sends a booking here as soon as it is made, and again for a change
 * or a cancellation. We store it by izhinga_booking_id; the same id sent again replaces what we
 * hold. Consent for web check-in is not part of this call (FLT-02). Nothing is logged but counts
 * and codes.
 */
export const POST = route(
  async (ctx) => {
    const client = await requireApiClient(ctx.req);
    await rateLimit(ctx, 'flight-booking', 120, 60);
    const input = await readJson(ctx.req, bookingIntakeSchema, MAX_BODY_BYTES);
    const actor = { clientId: client._id, requestId: ctx.requestId };

    if (input.booking_status === 'cancelled') {
      try {
        const res = await cancelFlightBooking({ bookingId: input.izhinga_booking_id, ...actor });
        await releaseTrackedFlights(input.izhinga_booking_id);
        return ok(
          ctx,
          {
            izhinga_booking_id: input.izhinga_booking_id,
            stored: true,
            created: false,
            revision: res.revision,
            booking_status: 'cancelled',
            data_kept_until: res.purgeAfter.toISOString(),
            legs: [],
          },
          200,
          { 'Cache-Control': 'no-store' },
        );
      } catch (e) {
        if (e instanceof NotFoundError) {
          throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
        }
        throw e;
      }
    }

    const key = getDataKey();
    if (!key) {
      throw new ApiError(503, 'NOT_CONFIGURED', 'The service cannot store bookings yet.', true);
    }

    let trip: NormalizedTrip;
    try {
      trip = normalizeTrip(input);
    } catch (e) {
      if (e instanceof IntakeProblem) throw new ApiError(422, 'INVALID_BOOKING', e.message);
      throw e;
    }

    const today = indiaToday();
    const hotel = input.linked_hotel;
    const intakeLegs = toIntakeLegs(trip.legs, key, input.izhinga_booking_id, today);
    const res = await storeFlightBooking({
      bookingId: input.izhinga_booking_id,
      bookingStatus: input.booking_status,
      tripKind: trip.tripKind,
      tripType: trip.tripType,
      ...(input.user_id ? { userId: input.user_id } : {}),
      ...(input.booked_at ? { bookedAt: new Date(input.booked_at) } : {}),
      ...(hotel && (hotel.city || hotel.check_in_date || hotel.check_out_date || hotel.name)
        ? {
            linkedHotel: {
              ...(hotel.city ? { city: hotel.city } : {}),
              ...(hotel.check_in_date ? { checkInDate: hotel.check_in_date } : {}),
              ...(hotel.check_out_date ? { checkOutDate: hotel.check_out_date } : {}),
              ...(hotel.name ? { name: hotel.name } : {}),
            },
          }
        : {}),
      legs: intakeLegs,
      ...actor,
    });
    // The flights this booking sits on are linked after it is stored; a problem here never fails FLT-01.
    await trackBookingFlights(
      input.izhinga_booking_id,
      intakeLegs.map((l) => ({ legNo: l.plain.legNo, segments: l.plain.segments })),
      res.purgeAfter,
    );

    return ok(
      ctx,
      {
        izhinga_booking_id: input.izhinga_booking_id,
        stored: true,
        created: res.created,
        revision: res.revision,
        booking_status: input.booking_status,
        trip_type: trip.tripType,
        trip_kind: trip.tripKind,
        consent: res.consent === null ? 'not_recorded' : res.consent ? 'granted' : 'withdrawn',
        data_kept_until: res.purgeAfter.toISOString(),
        legs: trip.legs.map((l) => ({
          leg_no: l.legNo,
          route: l.route,
          checkin_eligible: checkinEligible(l, today),
          needs: l.needs,
        })),
      },
      res.created ? 201 : 200,
      { 'Cache-Control': 'no-store' },
    );
  },
  { crossOrigin: true },
);
