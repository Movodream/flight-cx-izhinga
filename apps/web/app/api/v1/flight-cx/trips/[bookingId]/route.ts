export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import type {
  LegCheckinState,
  PackingListDto,
  SealedLegDetails,
  TripStatusDto,
} from '@izhinga/contracts';
import { getTripStatus } from '@izhinga/database';
import { openJson } from '@izhinga/security';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo, getDataKey } from '@/lib/runtime';
import { hotelsFor, packingListFor } from '@/lib/trip-extras';

const SECTIONS = ['travellers', 'packing_list', 'hotels'] as const;
type Section = (typeof SECTIONS)[number];

/** `?include=travellers,hotels` picks sections. Without it every section is returned. */
function sections(req: Request): Set<Section> {
  const raw = new URL(req.url).searchParams.get('include');
  if (raw === null) return new Set(SECTIONS);
  const wanted = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const w of wanted) {
    if (!(SECTIONS as readonly string[]).includes(w)) {
      throw new ApiError(
        400,
        'INVALID_REQUEST',
        `Unknown section "${w.slice(0, 30)}". Use ${SECTIONS.join(', ')}.`,
      );
    }
  }
  return new Set(wanted as Section[]);
}

/**
 * Everything we hold for a booking: the flights, every traveller's details and contact, the
 * web check-in state with its boarding passes, the packing list and the hotels for the
 * destination. The reply is never cached. Details are never logged.
 *
 * `?include=` narrows it, for example `?include=` alone returns only the booking and check-in
 * state, which is cheap to poll. Weather for the packing list is looked up only when it is asked
 * for.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'trips-get', 600, 60);
    const bookingId = ctx.params.bookingId ?? '';
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(bookingId)) {
      throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    }
    const want = sections(ctx.req);
    await ensureMongo();
    const trip = await getTripStatus(bookingId);
    if (!trip) throw new ApiError(404, 'NOT_FOUND', 'Not found.');

    const key = getDataKey();
    const unavailable: string[] = [];
    if (want.has('travellers') && !key) unavailable.push('travellers');

    const legs: TripStatusDto['legs'] = trip.booking.legs.map((l) => {
      const job = l.jobId ? trip.jobs.get(String(l.jobId)) : undefined;
      const state: LegCheckinState =
        job?.status === 'completed'
          ? 'done'
          : job?.status === 'waiting'
            ? 'waiting'
            : 'not_requested';

      let sealed: SealedLegDetails | null = null;
      if (want.has('travellers') && key) {
        try {
          sealed = openJson<SealedLegDetails>(key, l.sealed);
        } catch {
          if (!unavailable.includes('travellers')) unavailable.push('travellers');
        }
      }

      const passes = trip.passes.filter((p) => l.jobId && String(p.jobId) === String(l.jobId));
      return {
        leg_no: l.legNo ?? 1,
        journey_leg: l.journeyLeg,
        ...(l.baggage ? { baggage: l.baggage } : {}),
        route: l.route,
        ...(l.travelDate ? { travel_date: l.travelDate } : {}),
        airline_code: l.airlineCode,
        ...(l.airlineName ? { airline_name: l.airlineName } : {}),
        ...(l.cabinClass ? { cabin_class: l.cabinClass } : {}),
        ...(l.flightStatus ? { flight_status: l.flightStatus } : {}),
        ticket_status: l.ticketStatus,
        needs: l.needs,
        flights: l.segments.map((s) => ({
          airline: s.airline,
          flight_number: s.flightNumber,
          from: s.from,
          ...(s.fromTerminal ? { from_terminal: s.fromTerminal } : {}),
          departs: s.departs,
          to: s.to,
          ...(s.toTerminal ? { to_terminal: s.toTerminal } : {}),
          ...(s.arrives ? { arrives: s.arrives } : {}),
          ...(s.fareClass ? { fare_class: s.fareClass } : {}),
        })),
        ...(sealed
          ? {
              travellers: {
                adults: l.adults ?? 0,
                children: l.children ?? 0,
                infants: l.infants ?? 0,
                passengers: (sealed.passengers ?? []).map((p) => ({
                  ...(p.title ? { title: p.title } : {}),
                  first_name: p.firstName,
                  last_name: p.lastName,
                  pax_type: p.paxType,
                  ...(p.dateOfBirth ? { date_of_birth: p.dateOfBirth } : {}),
                  ...(p.ticketNumber ? { ticket_number: p.ticketNumber } : {}),
                  ...(p.nationality ? { nationality: p.nationality } : {}),
                  ...(p.passportNumber ? { passport_number: p.passportNumber } : {}),
                  ...(p.passportExpiry ? { passport_expiry: p.passportExpiry } : {}),
                  ...(p.passportCountry ? { passport_country: p.passportCountry } : {}),
                })),
              },
              contact: {
                ...(sealed.pnr ? { pnr: sealed.pnr } : {}),
                ...(sealed.altPnr ? { reseller_reference: sealed.altPnr } : {}),
                ...(sealed.contact ? { email_or_last_name: sealed.contact } : {}),
                ...(sealed.phone ? { phone: sealed.phone } : {}),
                ...(sealed.email ? { email: sealed.email } : {}),
              },
            }
          : {}),
        checkin: {
          state,
          ...(job?.manual ? { marked_by_team: true } : {}),
          ...(state === 'done' && job?.finishedAt
            ? { completed_at: job.finishedAt.toISOString() }
            : {}),
          boarding_passes: passes.map((p) => ({
            id: String(p._id),
            file_name: p.fileName,
            content_type: p.contentType,
            size_bytes: p.sizeBytes,
            uploaded_at: p.createdAt.toISOString(),
            download_path: `/api/v1/flight-cx/trips/${trip.booking.bookingId}/passes/${String(p._id)}`,
          })),
        },
      };
    });

    // A section that cannot be built right now is named, so the app can show the rest.
    let packing: PackingListDto | undefined;
    let hotels: unknown;
    const cancelled = trip.booking.bookingStatus === 'cancelled';
    if (want.has('packing_list') && !cancelled) {
      try {
        packing = (await packingListFor(trip.booking)) ?? undefined;
      } catch {
        unavailable.push('packing_list');
      }
    }
    if (want.has('hotels') && !cancelled) {
      try {
        hotels = (await hotelsFor(trip.booking)) ?? undefined;
      } catch {
        unavailable.push('hotels');
      }
    }

    const body: TripStatusDto = {
      izhinga_booking_id: trip.booking.bookingId,
      booking_status: trip.booking.bookingStatus ?? 'confirmed',
      ...(trip.booking.tripType ? { trip_type: trip.booking.tripType } : {}),
      trip_kind: trip.booking.tripKind,
      consent_web_checkin: trip.booking.consent?.webCheckin ?? null,
      times_received: trip.booking.revision,
      ...(trip.booking.purgeAfter
        ? { data_kept_until: trip.booking.purgeAfter.toISOString() }
        : {}),
      legs,
      ...(packing ? { packing_list: packing } : {}),
      ...(hotels ? { hotels } : {}),
      ...(unavailable.length ? { unavailable } : {}),
      updated_at: trip.booking.updatedAt.toISOString(),
    };
    return ok(ctx, body, 200, { 'Cache-Control': 'no-store' });
  },
  { crossOrigin: true },
);
