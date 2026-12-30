export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { statusQuerySchema } from '@izhinga/contracts';
import { getBookingLite } from '@izhinga/database';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { buildFlightExperience } from '@/lib/flight-experience';
import { getFlightProvider } from '@/lib/flight-tracking';
import { ensureMongo, getEnv } from '@/lib/runtime';

/**
 * FLT-06. The stored status of every flight in a booking, in travel order, for one customer. It
 * reads only what we hold: it never asks a provider, so an app refresh costs no provider call. A
 * flight with no data yet shows its booked times and STATUS_PENDING; old data is marked STALE.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    const sp = new URL(ctx.req.url).searchParams;
    const parsed = statusQuerySchema.safeParse({
      izhinga_booking_id: sp.get('izhinga_booking_id') ?? undefined,
      segment_id: sp.get('segment_id') ?? undefined,
      response_version: sp.get('response_version') ?? undefined,
    });
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_REQUEST',
        'Send izhinga_booking_id (the id used when the booking was created). response_version, if sent, must be 2.',
      );
    }
    // The customer is needed before anything is looked up, so a missing one never reveals whether a booking exists.
    const who = ctx.req.headers.get('x-user-id')?.trim();
    if (!who) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Send the signed-in customer in X-User-Id.');
    }
    const env = getEnv();
    await ensureMongo();
    const booking = await getBookingLite(parsed.data.izhinga_booking_id);
    // A booking belongs to one customer: the app says whose it is, and it must match the booking.
    if (!booking || !booking.userId || booking.userId !== who) {
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
    }
    const providerConfigured =
      env.FLIGHT_PROVIDER === 'cirium'
        ? Boolean(env.CIRIUM_API_BASE_URL && env.CIRIUM_API_IDENTIFIER && env.CIRIUM_API_SECRET)
        : env.FLIGHT_PROVIDER === 'mock'
          ? getFlightProvider(env) !== undefined
          : false;
    const body = await buildFlightExperience({
      booking,
      env,
      segmentId: parsed.data.segment_id,
      now: new Date(),
      providerConfigured,
    });
    if (body.flights.length === 0 && booking.bookingStatus !== 'cancelled') {
      throw parsed.data.segment_id
        ? new ApiError(404, 'SEGMENT_NOT_FOUND', 'This booking has no such segment.')
        : new ApiError(422, 'NO_FLIGHT', 'This booking has no flight.');
    }
    return ok(ctx, body, 200, { 'Cache-Control': 'no-store' });
  },
  { crossOrigin: true },
);
