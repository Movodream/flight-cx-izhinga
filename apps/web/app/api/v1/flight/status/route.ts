export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { statusQuerySchema } from '@izhinga/contracts';
import { airportCountriesRef, getBooking, readBookingFlightStatus } from '@izhinga/database';
import { bookedTimes, normaliseFlight, segmentIdOf, viewOf } from '@izhinga/flight-tracking';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { trackingEnvironment } from '@/lib/flight-tracking';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo, getEnv } from '@/lib/runtime';

/**
 * FLT-06. The stored status of every flight in a booking, in travel order. It reads only what we
 * hold: it never asks a provider, so an app refresh costs no provider call. A flight with no data
 * yet shows its booked times and STATUS_PENDING; old data is marked STALE with its own timestamps.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'flight-status', 120, 60);
    const sp = new URL(ctx.req.url).searchParams;
    const parsed = statusQuerySchema.safeParse({
      izhinga_booking_id: sp.get('izhinga_booking_id') ?? undefined,
      segment_id: sp.get('segment_id') ?? undefined,
    });
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_REQUEST',
        'Send izhinga_booking_id, the id used when the booking was created.',
      );
    }
    const env = getEnv();
    await ensureMongo();
    const booking = await getBooking(parsed.data.izhinga_booking_id);
    if (!booking)
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
    if (booking.bookingStatus === 'cancelled') {
      throw new ApiError(409, 'BOOKING_CANCELLED', 'This booking was cancelled.');
    }
    const environment = trackingEnvironment(env);
    const rows = new Map(
      (await readBookingFlightStatus(environment, booking.bookingId, env.FLIGHT_PROVIDER)).map(
        (r) => [r.segmentId, r],
      ),
    );
    const countries = await airportCountriesRef(
      booking.legs.flatMap((l) => l.segments.flatMap((s) => [s.from, s.to])),
    );
    const now = new Date();
    const legs = booking.legs
      .map((l, i) => ({ l, legNo: l.legNo ?? (l.journeyLeg === 'RETURN' ? 2 : i + 1) }))
      .sort((a, b) => a.legNo - b.legNo);

    const flights: Array<Record<string, unknown>> = [];
    for (const { l, legNo } of legs) {
      l.segments.forEach((seg, si) => {
        const segmentId = segmentIdOf(legNo, si);
        if (parsed.data.segment_id && parsed.data.segment_id !== segmentId) return;
        const row = rows.get(segmentId);
        const times = bookedTimes(seg, countries);
        const bookedDep = row?.flight?.bookedDepartureAt ?? times?.departureAt;
        if (!bookedDep) return;
        const bookedArr = row?.flight?.bookedArrivalAt ?? times?.arrivalAt ?? null;
        const snap = row?.snapshot ?? null;
        const monitoring = row?.monitoring?.state ?? 'PENDING';
        const f = snap?.fields ?? null;
        const view = viewOf({
          fields: f,
          bookedDepartureAt: bookedDep.toISOString(),
          bookedArrivalAt: bookedArr ? bookedArr.toISOString() : null,
          lastCheckedAt: snap ? snap.lastCheckedAt.toISOString() : null,
          monitoring,
          now,
          staleMinutes: env.FLIGHT_STALE_MINUTES,
          delayThresholdMin: env.FLIGHT_DELAY_THRESHOLD_MIN,
        });
        const { carrier, number } = normaliseFlight(seg.airline, seg.flightNumber);
        flights.push({
          segment_id: segmentId,
          leg_no: legNo,
          flight_uid: row?.flight?.flightUid ?? null,
          flight_number: `${carrier}${number}`,
          origin: seg.from.toUpperCase(),
          destination: seg.to.toUpperCase(),
          operational_status: view.operational_status,
          display_status: view.display_status,
          monitoring_state: monitoring,
          data_state: view.data_state,
          booked_departure_at: bookedDep.toISOString(),
          scheduled_departure_at: view.scheduled_departure_at,
          estimated_departure_at: f?.estimated_departure_at ?? null,
          actual_departure_at: f?.actual_departure_at ?? null,
          scheduled_arrival_at: view.scheduled_arrival_at,
          estimated_arrival_at: f?.estimated_arrival_at ?? null,
          actual_arrival_at: f?.actual_arrival_at ?? null,
          departure_delay_minutes: view.departure_delay_minutes,
          arrival_delay_minutes: view.arrival_delay_minutes,
          departure_terminal: f?.departure_terminal ?? seg.fromTerminal ?? null,
          departure_gate: f?.departure_gate ?? null,
          arrival_terminal: f?.arrival_terminal ?? seg.toTerminal ?? null,
          arrival_gate: f?.arrival_gate ?? null,
          baggage_claim: f?.baggage_claim ?? null,
          diverted_to: f?.diverted_to ?? null,
          time_basis: row?.flight?.timeBasis ?? times?.basis ?? 'assumed_utc',
          source: snap?.source ?? null,
          source_updated_at: snap ? snap.sourceUpdatedAt.toISOString() : null,
          last_checked_at: snap ? snap.lastCheckedAt.toISOString() : null,
        });
      });
    }
    if (parsed.data.segment_id && flights.length === 0) {
      throw new ApiError(404, 'SEGMENT_NOT_FOUND', 'This booking has no such segment.');
    }
    if (flights.length === 0) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight.');
    return ok(
      ctx,
      {
        izhinga_booking_id: booking.bookingId,
        booking_status: booking.bookingStatus ?? 'confirmed',
        flights,
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  },
  { crossOrigin: true },
);
