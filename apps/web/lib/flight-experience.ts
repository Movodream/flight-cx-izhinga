import { airlineCheckinUrl } from '@izhinga/contracts';
import type { Env } from '@izhinga/config';
import {
  getBooking,
  listTimingRulesCached,
  readCheckinContext,
  readBookingFlightExperience,
  type CheckinTimingRuleRecord,
} from '@izhinga/database';
import {
  activityList,
  bookedTimes,
  boardingPassView,
  nextActionOf,
  passMapping,
  checkIntervalMin,
  passengerIds,
  providerStatusOf,
  segmentIdOf,
  staleAfterMinutes,
  viewV2,
  wireFlight,
  webCheckinView,
  type ActivityDraft,
  type PassInput,
} from '@izhinga/flight-tracking';
import { airportZones } from './airport-zones';
import { trackingEnvironment } from './flight-tracking';
import { effectiveTiming } from './timing-rules';

type Booking = NonNullable<Awaited<ReturnType<typeof getBooking>>>;

const GATE_TYPES = new Set(['GATE_ASSIGNED', 'GATE_CHANGED']);

/**
 * The V2 answer for one booking. It reads only what we already hold: no provider is called, nothing
 * is written, and no document is made. When the provider is off or its answer is old, the flight
 * falls back to the last-known or booked values and everything else (check-in, boarding passes,
 * activities, next action) carries on from our own records.
 */
export async function buildFlightExperience(args: {
  booking: Booking;
  env: Env;
  segmentId: string | undefined;
  now: Date;
  providerConfigured: boolean;
}) {
  const { booking, env, now } = args;
  const environment = trackingEnvironment(env);
  const legs = booking.legs
    .map((l, i) => ({ l, legNo: l.legNo ?? (l.journeyLeg === 'RETURN' ? 2 : i + 1) }))
    .sort((a, b) => a.legNo - b.legNo);
  const cancelled = booking.bookingStatus === 'cancelled';

  const jobIds = legs.map((x) => x.l.jobId).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const [flightData, zones, ctx, saved] = await Promise.all([
    readBookingFlightExperience({
      environment,
      bookingId: booking.bookingId,
      provider: env.FLIGHT_PROVIDER,
      eventsPerFlight: 200,
    }),
    airportZones(legs.flatMap(({ l }) => l.segments.flatMap((s) => [s.from, s.to]))),
    readCheckinContext(jobIds),
    listTimingRulesCached(),
  ]);
  const rowsList = flightData.rows;
  const rows = new Map(rowsList.map((r) => [r.segmentId, r]));
  const timingByCode = new Map<string, CheckinTimingRuleRecord>(saved.map((r) => [r.code, r]));
  const changes = { events: flightData.events.slice(0, 200), total: flightData.totalEvents };

  const segByUid = new Map<string, string>();
  for (const r of rowsList) if (r.flight) segByUid.set(r.flight.flightUid, r.segmentId);

  const drafts: ActivityDraft[] = [];
  drafts.push({
    key: `booking:${booking.bookingId}:confirmed`,
    type: 'BOOKING_CONFIRMED',
    segment_id: null,
    passenger_id: null,
    status: 'COMPLETED',
    source: 'IZHINGA',
    occurred_at: booking.bookedAt ?? booking.createdAt,
  });
  if (cancelled) {
    drafts.push({
      key: `booking:${booking.bookingId}:cancelled`,
      type: 'BOOKING_CANCELLED',
      segment_id: null,
      passenger_id: null,
      status: 'COMPLETED',
      source: 'IZHINGA',
      occurred_at: booking.updatedAt,
    });
  }

  const flights: Array<ReturnType<typeof wireFlight>> = [];
  const nextSegments: Parameters<typeof nextActionOf>[0]['segments'] = [];
  let internalCount = 0;

  for (const { l, legNo } of legs) {
    const ids = passengerIds(Math.max(1, (l.adults ?? 0) + (l.children ?? 0) + (l.infants ?? 0)));
    const job = l.jobId ? ctx.jobs.get(String(l.jobId)) : undefined;
    const passes: PassInput[] = (l.jobId ? (ctx.passes.get(String(l.jobId)) ?? []) : []).map(
      (p) => ({
        id: String(p._id),
        passengerId: p.passengerId,
        contentType: p.contentType,
        createdAt: p.createdAt,
      }),
    );
    const passPax = new Set(passMapping(ids, passes).keys());
    const timing = effectiveTiming(l.airlineCode, timingByCode);
    const airlineUrl =
      timingByCode.get(l.airlineCode.toUpperCase())?.checkinUrl ?? airlineCheckinUrl(l.airlineCode);

    l.segments.forEach((seg, si) => {
      const segmentId = segmentIdOf(legNo, si);
      const row = rows.get(segmentId);
      const times = bookedTimes(seg, zones);
      const bookedDep = row?.flight?.bookedDepartureAt ?? times?.departureAt;
      if (!bookedDep) return;
      const bookedArr = row?.flight?.bookedArrivalAt ?? times?.arrivalAt ?? null;
      const snap = row?.snapshot ?? null;
      const basis = row?.flight?.timeBasis ?? times?.basis ?? 'assumed_utc';
      const view = viewV2({
        fields: snap?.fields ?? null,
        fieldTimes: snap?.fieldTimes ?? null,
        source: snap?.source ?? null,
        lastCheckedAt: snap ? snap.lastCheckedAt.toISOString() : null,
        sourceUpdatedAt: snap ? snap.sourceUpdatedAt.toISOString() : null,
        lastAttemptAt: row?.monitoring?.lastAttemptAt
          ? row.monitoring.lastAttemptAt.toISOString()
          : null,
        bookedDepartureAt: bookedDep.toISOString(),
        bookedArrivalAt: bookedArr ? bookedArr.toISOString() : null,
        bookedDepartureTerminal: seg.fromTerminal ?? null,
        bookedArrivalTerminal: seg.toTerminal ?? null,
        monitoring: row?.monitoring?.state ?? 'PENDING',
        now,
        staleMinutes: staleAfterMinutes(
          env.FLIGHT_STALE_MINUTES,
          checkIntervalMin({
            from: now,
            departureAt: bookedDep,
            arrivalAt: bookedArr,
            farMinutes: env.FLIGHT_RECONCILE_INTERVAL_MIN,
          }),
        ),
        delayThresholdMin: env.FLIGHT_DELAY_THRESHOLD_MIN,
        serveCached: env.FLIGHT_SERVE_CACHED,
        departureZone: zones.get(seg.from.toUpperCase()) ?? null,
        arrivalZone: zones.get(seg.to.toUpperCase()) ?? null,
        timeBasis: basis,
      });

      const linkPath = airlineUrl
        ? `/api/v1/flight/check-in-link?izhinga_booking_id=${encodeURIComponent(booking.bookingId)}&segment_id=${segmentId}`
        : null;
      const checkin = webCheckinView({
        passengers: ids,
        ticketed: l.ticketed,
        bookingCancelled: cancelled,
        international: booking.tripKind === 'international',
        airline: l.airlineCode,
        timing,
        scheduledDepartureAt: view.scheduled_departure_at,
        timeBasis: basis,
        job: job ? { status: job.status, finishedAt: job.finishedAt } : null,
        passPassengers: passPax,
        now,
        linkPath,
      });
      const done = new Set(
        checkin.passengers.filter((p) => p.status === 'COMPLETED').map((p) => p.passenger_id),
      );
      const pass = boardingPassView({ passengers: cancelled ? [] : ids, passes, checkedIn: done });

      const uid = row?.flight?.flightUid ?? null;
      const gateEvent = uid
        ? changes.events.find((e) => e.flightUid === uid && GATE_TYPES.has(e.type))
        : undefined;
      nextSegments.push({
        segment_id: segmentId,
        display_status: view.display_status,
        data_state: view.data_state,
        departure_gate: view.departure_gate,
        departure_timezone: view.departure_timezone,
        baggage_claim: view.baggage_claim,
        gate_changed_at: gateEvent?.occurredAt ?? null,
        checkin,
        pass,
      });

      if (job?.status === 'completed' && job.finishedAt && si === 0) {
        internalCount += 1;
        drafts.push({
          key: `job:${String(job._id)}:done`,
          type: 'WEB_CHECK_IN_COMPLETED',
          segment_id: segmentId,
          passenger_id: null,
          status: 'COMPLETED',
          source: 'IZHINGA',
          occurred_at: job.finishedAt,
        });
      }
      if (si === 0) {
        for (const p of passes) {
          internalCount += 1;
          const target =
            p.passengerId && ids.includes(p.passengerId)
              ? p.passengerId
              : ids.length === 1
                ? ids[0]!
                : null;
          drafts.push({
            key: `pass:${p.id}`,
            type: 'BOARDING_PASS_AVAILABLE',
            segment_id: segmentId,
            passenger_id: target,
            status: 'COMPLETED',
            source: 'IZHINGA',
            occurred_at: p.createdAt,
          });
        }
      }

      flights.push(wireFlight(segmentId, view, checkin, pass));
    });
  }

  for (const e of changes.events) {
    const segmentId = segByUid.get(e.flightUid) ?? null;
    const row = segmentId ? rows.get(segmentId) : undefined;
    drafts.push({
      key: `flight:${e.flightUid}:${e.dedupeKey}`,
      type: e.type,
      segment_id: segmentId,
      passenger_id: null,
      status: 'COMPLETED',
      source: row?.snapshot?.source ?? 'CIRIUM',
      occurred_at: e.occurredAt,
      ...(e.detail ? { metadata: e.detail } : {}),
    });
  }

  // Scope: one segment asked for gives that flight, its own activities and the booking-level ones.
  const wanted = args.segmentId;
  const shownFlights = wanted ? flights.filter((f) => f.segment_id === wanted) : flights;
  const shownNext = wanted ? nextSegments.filter((s) => s.segment_id === wanted) : nextSegments;
  const shownDrafts = wanted
    ? drafts.filter((d) => d.segment_id === null || d.segment_id === wanted)
    : drafts;

  const provider = env.FLIGHT_PROVIDER;
  const providerStatus = providerStatusOf({
    provider,
    configured: args.providerConfigured,
    monitoringEnabled: env.FLIGHT_MONITORING_ENABLED,
    killSwitch: env.FLIGHT_PROVIDER_KILL_SWITCH,
    bookingCancelled: cancelled,
    flights: shownNext.map((s, i) => ({
      monitoring: shownFlights[i]?.status.monitoring ?? 'PENDING',
      data: s.data_state,
      display: s.display_status,
    })),
  });
  const fallbackActive = shownFlights.some((f) => f.status.basis !== 'LIVE_PROVIDER');

  // The revision only goes up when something material is added, so repeat reads show the same number.
  const revision = booking.revision + changes.total + internalCount + (cancelled ? 1 : 0);

  return {
    schema_version: '2.0',
    izhinga_booking_id: booking.bookingId,
    // The app sent the status, so it is only repeated when it matters: a cancelled booking.
    ...(cancelled ? { booking_status: 'cancelled' as const } : {}),
    response_generated_at: now.toISOString(),
    revision,
    flight_tracking: {
      tracking_enabled:
        provider !== 'none' &&
        args.providerConfigured &&
        env.FLIGHT_MONITORING_ENABLED &&
        !cancelled,
      provider_status: providerStatus,
      fallback_active: fallbackActive,
    },
    flights: shownFlights,
    next_action: nextActionOf({
      bookingCancelled: cancelled,
      segments: shownNext,
      now,
    }),
    activities: activityList(shownDrafts, 50),
  };
}
