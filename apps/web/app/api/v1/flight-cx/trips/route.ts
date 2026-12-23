export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  IntakeProblem,
  normalizeTrip,
  tripIntakeSchema,
  type NormalizedLeg,
} from '@izhinga/contracts';
import { ConsentRequiredError, storeFlightBooking, type IntakeLeg } from '@izhinga/database';
import { fingerprint, sealJson } from '@izhinga/security';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { getDataKey } from '@/lib/runtime';

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * The app sends a ticketed flight booking (one or two legs) here. We store it, and when the
 * traveller agreed to web check-in we open one hand check-in job per leg. Nothing is logged but
 * counts and codes.
 */
export const POST = route(
  async (ctx) => {
    const client = await requireApiClient(ctx.req);
    await rateLimit(ctx, 'trips-post', 120, 60);
    const input = await readJson(ctx.req, tripIntakeSchema, MAX_BODY_BYTES);

    const key = getDataKey();
    if (!key) {
      throw new ApiError(503, 'NOT_CONFIGURED', 'The service cannot store bookings yet.', true);
    }

    let normalized: NormalizedLeg[];
    try {
      normalized = normalizeTrip(input);
    } catch (e) {
      if (e instanceof IntakeProblem) throw new ApiError(422, 'INVALID_BOOKING', e.message);
      throw e;
    }

    // A flight that has already departed cannot be checked in. Dates are airport-local, so compare in India time.
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const legs: IntakeLeg[] = normalized.map((leg) => {
      const lead = leg.details.passengers[0];
      const canCheckIn =
        leg.ticketed &&
        !(leg.travelDate && leg.travelDate < today) &&
        !leg.needs.includes('pnr') &&
        !leg.needs.includes('passengers');
      const { details, tripKind: _kind, ...rest } = leg;
      void _kind;
      return {
        plain: rest,
        sealed: sealJson(key, details),
        ...(canCheckIn && details.pnr && lead
          ? {
              job: {
                airline: leg.airlineCode,
                fingerprint: fingerprint(key, 'trip-leg', input.izhinga_booking_id, leg.journeyLeg),
                bookingHint: `••••${details.pnr.slice(-2)}`,
                customerName: `${lead.firstName} ${lead.lastName}`.slice(0, 100),
                ...(details.passengers.length > 1
                  ? { passengerLabel: `${details.passengers.length} passengers` }
                  : {}),
                route: leg.route,
                ...(leg.travelDate ? { travelDate: leg.travelDate } : {}),
              },
            }
          : {}),
      };
    });

    try {
      const res = await storeFlightBooking({
        bookingId: input.izhinga_booking_id,
        tripKind: normalized.some((l) => l.tripKind === 'international')
          ? 'international'
          : 'domestic',
        consent: input.consent_web_checkin,
        legs,
        clientId: client._id,
        requestId: ctx.requestId,
      });
      return ok(
        ctx,
        {
          izhinga_booking_id: input.izhinga_booking_id,
          stored: true,
          created: res.created,
          consent_web_checkin: res.consent,
          legs: normalized.map((l) => ({
            journey_leg: l.journeyLeg,
            route: l.route,
            trip_kind: l.tripKind,
            checkin_possible:
              l.ticketed && !l.needs.includes('pnr') && !(l.travelDate && l.travelDate < today),
            needs: l.needs,
          })),
        },
        res.created ? 201 : 200,
        { 'Cache-Control': 'no-store' },
      );
    } catch (e) {
      if (e instanceof ConsentRequiredError) {
        throw new ApiError(
          422,
          'CONSENT_REQUIRED',
          'consent_web_checkin (true or false) is required the first time a booking is sent.',
        );
      }
      throw e;
    }
  },
  { crossOrigin: true },
);
