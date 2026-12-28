import { z } from 'zod';

/**
 * The booking the app sends us after a flight is ticketed. It is the booking JSON as the app holds
 * it, so unknown fields are accepted but DROPPED here: pricing, commissions, GST, invoices, PAN,
 * addresses and fare rules are never read, stored or logged. Only the fields below survive.
 */

const text = (max: number) =>
  z.preprocess(
    (v) => (v === null || v === undefined ? undefined : String(v).trim() || undefined),
    z.string().max(max).optional(),
  );
const upper = (max: number) =>
  z.preprocess(
    (v) =>
      v === null || v === undefined ? undefined : String(v).trim().toUpperCase() || undefined,
    z.string().max(max).optional(),
  );
const flag = z.preprocess(
  (v) => (typeof v === 'string' ? v.toLowerCase() === 'true' : v),
  z.boolean().optional(),
);

const airport = z.object({
  AirportCode: upper(3),
  Terminal: text(10),
  CountryCode: upper(2),
});
const segmentSchema = z.object({
  Origin: z.object({ Airport: airport.optional(), DepTime: text(40) }).optional(),
  Destination: z.object({ Airport: airport.optional(), ArrTime: text(40) }).optional(),
  Airline: z
    .object({ AirlineCode: upper(3), FlightNumber: text(8), FareClass: text(4) })
    .optional(),
  AirlinePNR: upper(12),
});

const passengerSchema = z.object({
  title: text(10),
  first_name: text(60),
  last_name: text(60),
  pax_type: upper(4),
  date_of_birth: text(30),
  ticket_number: text(30),
  booking_status: upper(20),
  // International: sent here, or found under the vendor response (see below).
  nationality: upper(3),
  passport_number: text(20),
  passport_expiry: text(30),
  passport_country: upper(3),
});

const itineraryPassenger = z.object({
  FirstName: text(60),
  LastName: text(60),
  ContactNo: text(20),
  Email: text(120),
  IsLeadPax: flag,
  PassportNo: text(20),
  PassportExpiry: text(30),
  Nationality: upper(3),
  CountryCode: upper(3),
});

/** Most journeys one booking may hold (multi-city). */
export const MAX_LEGS = 6;

export const legSchema = z.object({
  izhinga_booking_id: text(64),
  vendor_booking_id: text(64),
  /** 1, 2, 3 … in travel order. If missing, the position in the list (or ONWARD = 1, RETURN = 2). */
  leg_no: z.number().int().min(1).max(MAX_LEGS).optional(),
  /** `ticketed` is the only value that makes web check-in possible. `b_status` is the older name. */
  ticket_status: upper(20),
  b_status: upper(20),
  baggage: z.object({ checkin: text(30), cabin: text(30) }).optional(),
  flight_status: text(30),
  journey_type: upper(12),
  journey_leg: upper(10),
  is_lcc: flag,
  cabin_class: text(20),
  airline: z.object({ code: upper(3), name: text(60) }).optional(),
  pnrs: z
    .array(z.object({ pnr: upper(12), airline_code: upper(3) }))
    .max(6)
    .optional(),
  passengers: z.array(passengerSchema).max(9).optional(),
  segments: z.array(segmentSchema).min(1).max(6),
  contact: z.object({ phone: text(20), email: text(120) }).optional(),
  vendor_booking_response: z
    .array(
      z.object({
        bookingResponse: z
          .object({
            FlightItinerary: z
              .object({
                PNR: upper(12),
                IsDomestic: flag,
                Passenger: z.array(itineraryPassenger).max(9).optional(),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .max(2)
    .optional(),
});

export const BOOKING_STATUSES = ['confirmed', 'rescheduled', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const TRIP_TYPES = ['one_way', 'round_trip', 'multi_city'] as const;
export type TripType = (typeof TRIP_TYPES)[number];

const lower = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : v);
const isoDate = z.preprocess(
  (v) => (v === null || v === undefined ? undefined : String(v).trim().slice(0, 10) || undefined),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-11')
    .optional(),
);

export const bookingIntakeSchema = z
  .object({
    izhinga_booking_id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9._:-]+$/, 'Use letters, digits and . _ : - only'),
    booking_status: z.preprocess(lower, z.enum(BOOKING_STATUSES)),
    /** The customer's id in the booking system. Kept as a reference only. */
    user_id: text(64),
    /** When the booking was made, ISO 8601. */
    booked_at: z.preprocess(
      (v) => (v === null || v === undefined ? undefined : String(v).trim() || undefined),
      z
        .string()
        .max(40)
        .refine((v) => Number.isFinite(Date.parse(v)), 'Use an ISO date and time')
        .optional(),
    ),
    trip_type: z.preprocess(lower, z.enum(TRIP_TYPES).optional()),
    legs: z.array(legSchema).max(MAX_LEGS).optional(),
    /** A hotel booked together with the trip. */
    linked_hotel: z
      .object({
        city: text(80),
        check_in_date: isoDate,
        check_out_date: isoDate,
        name: text(120),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.booking_status !== 'cancelled' && (!v.legs || v.legs.length === 0)) {
      ctx.addIssue({ code: 'custom', path: ['legs'], message: 'Send at least one leg.' });
    }
  });
export type BookingIntakeInput = z.infer<typeof bookingIntakeSchema>;

/** FLT-02: the customer's yes or no to web check-in, for the whole booking. */
export const consentInputSchema = z.object({
  izhinga_booking_id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._:-]+$/, 'Use letters, digits and . _ : - only'),
  consent: z.boolean(),
});
export type ConsentInput = z.infer<typeof consentInputSchema>;

/** FLT-03 and the other GET calls: the booking is named in the query string. */
export const packingQuerySchema = z.object({
  izhinga_booking_id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._:-]+$/),
});

/** FLT-05: the booking, and how many hotels to list under each popular destination. */
export const hotelsQuerySchema = packingQuerySchema.extend({
  per_destination: z.coerce.number().int().min(1).max(20).default(10),
});

export type CheckinTaskState = 'open' | 'cancelled' | 'done' | 'none';
export type NoTaskReason =
  | 'not_ticketed'
  | 'no_airline_reference'
  | 'no_traveller'
  | 'flight_departed'
  | 'consent_withdrawn'
  | 'not_eligible';

// ---------- normalised shape ----------

/** A readable name for a leg: ONWARD, RETURN, or LEG_3 and up in a multi-city trip. */
export type JourneyLeg = string;
export type TripKind = 'domestic' | 'international';

export interface NormalizedSegment {
  airline: string;
  flightNumber: string;
  from: string;
  fromTerminal?: string;
  /** Local time at the airport, exactly as the booking gave it. */
  departs: string;
  to: string;
  toTerminal?: string;
  arrives?: string;
  fareClass?: string;
}

export interface NormalizedPassenger {
  title?: string;
  firstName: string;
  lastName: string;
  paxType: string;
  dateOfBirth?: string;
  ticketNumber?: string;
  nationality?: string;
  passportNumber?: string;
  passportExpiry?: string;
  passportCountry?: string;
}

/** What is encrypted at rest. */
export interface SealedLegDetails {
  /** The reference the airline's own site expects. */
  pnr?: string;
  /** The reseller's reference, kept because it can differ from the airline's. */
  altPnr?: string;
  /** Email or last name, as the airline's page asks. */
  contact: string;
  phone?: string;
  email?: string;
  passengers: NormalizedPassenger[];
  /** The flights of this leg, so the team can find the booking on the airline's site. */
  flights?: NormalizedSegment[];
}

export interface NormalizedLeg {
  /** 1, 2, 3 … in travel order. */
  legNo: number;
  journeyLeg: JourneyLeg;
  baggage?: { checkin?: string; cabin?: string };
  tripKind: TripKind;
  airlineCode: string;
  airlineName?: string;
  isLcc: boolean;
  cabinClass?: string;
  ticketed: boolean;
  ticketStatus: string;
  flightStatus?: string;
  route: string;
  /** YYYY-MM-DD of the first departure, local to the airport. */
  travelDate?: string;
  destinationCountry?: string;
  segments: NormalizedSegment[];
  adults: number;
  children: number;
  infants: number;
  /** What is still missing for a check-in, for the team to chase. */
  needs: Array<'pnr' | 'passengers' | 'passport' | 'contact'>;
  details: SealedLegDetails;
}

const PNR = /^[A-Z0-9]{5,8}$/;
const norm = (s?: string) => (s ?? '').toLowerCase().replace(/[^a-z]/g, '');

export class IntakeProblem extends Error {}

export function normalizeLeg(
  raw: z.infer<typeof legSchema>,
  index: number,
  bookingId: string,
): NormalizedLeg {
  if (raw.izhinga_booking_id && raw.izhinga_booking_id !== bookingId) {
    throw new IntakeProblem('A leg carries a different izhinga_booking_id.');
  }
  const seg0 = raw.segments[0]!;
  const segLast = raw.segments[raw.segments.length - 1]!;
  const itinerary = raw.vendor_booking_response?.[0]?.bookingResponse?.FlightItinerary;

  const segments: NormalizedSegment[] = raw.segments.map((s) => ({
    airline: s.Airline?.AirlineCode ?? '',
    flightNumber: s.Airline?.FlightNumber ?? '',
    from: s.Origin?.Airport?.AirportCode ?? '',
    ...(s.Origin?.Airport?.Terminal ? { fromTerminal: s.Origin.Airport.Terminal } : {}),
    departs: s.Origin?.DepTime ?? '',
    to: s.Destination?.Airport?.AirportCode ?? '',
    ...(s.Destination?.Airport?.Terminal ? { toTerminal: s.Destination.Airport.Terminal } : {}),
    ...(s.Destination?.ArrTime ? { arrives: s.Destination.ArrTime } : {}),
    ...(s.Airline?.FareClass ? { fareClass: s.Airline.FareClass } : {}),
  }));
  if (segments.some((s) => !/^[A-Z]{3}$/.test(s.from) || !/^[A-Z]{3}$/.test(s.to))) {
    throw new IntakeProblem('Every segment needs 3-letter origin and destination airport codes.');
  }

  if (raw.journey_leg && raw.journey_leg !== 'ONWARD' && raw.journey_leg !== 'RETURN') {
    throw new IntakeProblem('journey_leg must be ONWARD or RETURN. Use leg_no for more legs.');
  }
  const legNo = raw.leg_no ?? (raw.journey_leg === 'RETURN' ? 2 : raw.journey_leg ? 1 : index + 1);

  const airlineCode = raw.airline?.code ?? raw.pnrs?.[0]?.airline_code ?? seg0.Airline?.AirlineCode;
  if (!airlineCode || !/^[A-Z0-9]{2,3}$/.test(airlineCode)) {
    throw new IntakeProblem('The airline code is missing.');
  }

  const countries = raw.segments.flatMap((s) => [
    s.Origin?.Airport?.CountryCode,
    s.Destination?.Airport?.CountryCode,
  ]);
  const tripKind: TripKind =
    itinerary?.IsDomestic === false || countries.some((c) => c && c !== 'IN')
      ? 'international'
      : 'domestic';

  const airlinePnr = [seg0.AirlinePNR, raw.pnrs?.[0]?.pnr, itinerary?.PNR].find(
    (p) => p && PNR.test(p),
  );
  const altPnr = [raw.pnrs?.[0]?.pnr, itinerary?.PNR].find(
    (p) => p && PNR.test(p) && p !== airlinePnr,
  );

  const extra = itinerary?.Passenger ?? [];
  const passengers: NormalizedPassenger[] = (raw.passengers ?? [])
    .filter((p) => p.first_name && p.last_name)
    .map((p, i) => {
      const match =
        extra.find(
          (e) => norm(e.FirstName) === norm(p.first_name) && norm(e.LastName) === norm(p.last_name),
        ) ?? extra[i];
      const passportNumber = p.passport_number ?? match?.PassportNo;
      const passportExpiry = p.passport_expiry ?? match?.PassportExpiry;
      const nationality = p.nationality ?? match?.Nationality;
      const passportCountry = p.passport_country ?? match?.CountryCode;
      return {
        ...(p.title ? { title: p.title } : {}),
        firstName: p.first_name!,
        lastName: p.last_name!,
        paxType: p.pax_type ?? 'ADT',
        ...(p.date_of_birth ? { dateOfBirth: p.date_of_birth.slice(0, 10) } : {}),
        ...(p.ticket_number ? { ticketNumber: p.ticket_number } : {}),
        ...(nationality ? { nationality } : {}),
        ...(passportNumber ? { passportNumber } : {}),
        ...(passportExpiry ? { passportExpiry: passportExpiry.slice(0, 10) } : {}),
        ...(passportCountry ? { passportCountry } : {}),
      };
    });

  const lead = extra.find((e) => e.IsLeadPax) ?? extra[0];
  const phone = raw.contact?.phone ?? lead?.ContactNo;
  const email = raw.contact?.email ?? lead?.Email;
  const leadPassenger = passengers[0];

  const needs: NormalizedLeg['needs'] = [];
  if (!airlinePnr) needs.push('pnr');
  if (passengers.length === 0) needs.push('passengers');
  if (tripKind === 'international' && passengers.some((p) => !p.passportNumber)) {
    needs.push('passport');
  }
  if (!email && !phone) needs.push('contact');

  const count = (t: string) => passengers.filter((p) => p.paxType === t).length;
  const status = raw.ticket_status ?? raw.b_status ?? 'UNKNOWN';
  const dep = segments[0]!.departs;
  return {
    legNo,
    // The readable name is set once the trip type is known (see normalizeTrip).
    journeyLeg: legNo === 1 ? 'ONWARD' : `LEG_${legNo}`,
    ...(raw.baggage && (raw.baggage.checkin || raw.baggage.cabin)
      ? {
          baggage: {
            ...(raw.baggage.checkin ? { checkin: raw.baggage.checkin } : {}),
            ...(raw.baggage.cabin ? { cabin: raw.baggage.cabin } : {}),
          },
        }
      : {}),
    tripKind,
    airlineCode,
    ...(raw.airline?.name ? { airlineName: raw.airline.name } : {}),
    isLcc: raw.is_lcc ?? false,
    ...(raw.cabin_class ? { cabinClass: raw.cabin_class } : {}),
    ticketed: status === 'TICKETED',
    ticketStatus: status,
    ...(raw.flight_status ? { flightStatus: raw.flight_status } : {}),
    route: `${segments[0]!.from}-${segments[segments.length - 1]!.to}`,
    ...(/^\d{4}-\d{2}-\d{2}/.test(dep) ? { travelDate: dep.slice(0, 10) } : {}),
    ...(segLast.Destination?.Airport?.CountryCode
      ? { destinationCountry: segLast.Destination.Airport.CountryCode }
      : {}),
    segments,
    adults: count('ADT'),
    children: count('CHD'),
    infants: count('INF'),
    needs,
    details: {
      ...(airlinePnr ? { pnr: airlinePnr } : {}),
      ...(altPnr ? { altPnr } : {}),
      contact: email ?? leadPassenger?.lastName ?? '',
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      passengers,
      flights: segments,
    },
  };
}

export interface NormalizedTrip {
  tripType: TripType;
  tripKind: TripKind;
  legs: NormalizedLeg[];
}

/**
 * The legs of a booking in travel order, with the trip type worked out. A one-way trip has one leg;
 * a round trip is two legs that end where they began; anything else is multi-city.
 */
export function normalizeTrip(input: BookingIntakeInput): NormalizedTrip {
  const raw = input.legs ?? [];
  const legs = raw
    .map((l, i) => normalizeLeg(l, i, input.izhinga_booking_id))
    .sort((a, b) => a.legNo - b.legNo);
  if (new Set(legs.map((l) => l.legNo)).size !== legs.length) {
    throw new IntakeProblem('Two legs have the same leg_no.');
  }
  const first = legs[0]?.segments[0];
  const lastLeg = legs[legs.length - 1];
  const back = lastLeg?.segments[lastLeg.segments.length - 1];
  const returnsHome =
    legs.length === 2 &&
    legs[0]!.segments[legs[0]!.segments.length - 1]?.to === legs[1]!.segments[0]?.from &&
    first?.from === back?.to;
  const derived: TripType =
    legs.length === 1 ? 'one_way' : returnsHome ? 'round_trip' : 'multi_city';
  const tripType = input.trip_type ?? derived;
  if (tripType === 'one_way' && legs.length !== 1) {
    throw new IntakeProblem('A one_way trip has exactly one leg.');
  }
  if (tripType === 'round_trip' && legs.length !== 2) {
    throw new IntakeProblem('A round_trip has exactly two legs.');
  }
  if (tripType === 'multi_city' && legs.length < 2) {
    throw new IntakeProblem('A multi_city trip has at least two legs.');
  }
  for (const l of legs) {
    l.journeyLeg =
      tripType === 'round_trip'
        ? l.legNo === 1
          ? 'ONWARD'
          : 'RETURN'
        : tripType === 'one_way'
          ? 'ONWARD'
          : `LEG_${l.legNo}`;
  }
  return {
    tripType,
    tripKind: legs.some((l) => l.tripKind === 'international') ? 'international' : 'domestic',
    legs,
  };
}

// ---------- what the app gets back ----------

export type LegCheckinState = 'not_requested' | 'waiting' | 'in_progress' | 'done';

/** Everything we hold about one booking, as the app receives it. Snake case, like the request. */
export interface TripStatusDto {
  izhinga_booking_id: string;
  booking_status: BookingStatus;
  trip_type?: TripType;
  trip_kind: TripKind;
  /** Null until the app has sent the customer's yes or no. */
  consent_web_checkin: boolean | null;
  /** How many times the app has sent this booking. */
  times_received: number;
  /** When all of this booking's data is deleted: 24 hours after the last arrival. */
  data_kept_until?: string;
  legs: Array<{
    leg_no: number;
    journey_leg: JourneyLeg;
    baggage?: { checkin?: string; cabin?: string };
    route: string;
    travel_date?: string;
    airline_code: string;
    airline_name?: string;
    cabin_class?: string;
    flight_status?: string;
    ticket_status: string;
    needs: string[];
    flights: Array<{
      airline: string;
      flight_number: string;
      from: string;
      from_terminal?: string;
      departs: string;
      to: string;
      to_terminal?: string;
      arrives?: string;
      fare_class?: string;
    }>;
    /** Present unless `include` leaves out `travellers`. */
    travellers?: {
      adults: number;
      children: number;
      infants: number;
      passengers: Array<{
        title?: string;
        first_name: string;
        last_name: string;
        pax_type: string;
        date_of_birth?: string;
        ticket_number?: string;
        nationality?: string;
        passport_number?: string;
        passport_expiry?: string;
        passport_country?: string;
      }>;
    };
    contact?: {
      pnr?: string;
      reseller_reference?: string;
      email_or_last_name?: string;
      phone?: string;
      email?: string;
    };
    checkin: {
      state: LegCheckinState;
      /** True when the team marked it done by hand. */
      marked_by_team?: boolean;
      completed_at?: string;
      boarding_passes: Array<{
        id: string;
        file_name: string;
        content_type: string;
        size_bytes: number;
        uploaded_at: string;
        /** Call this (with the same API key) for a 2-minute download link. */
        download_path: string;
      }>;
    };
  }>;
  /** The packing list, built from this booking. Left out when `include` omits it. */
  packing_list?: PackingListDto;
  /** Hotels for the destination. Left out when `include` omits it. */
  hotels?: unknown;
  /** Sections that could not be built right now, for example `packing_list`. */
  unavailable?: string[];
  updated_at: string;
}

// ---------- the packing list the app receives ----------

export type PackingPriority = 'essential' | 'recommended' | 'optional' | 'suggestion' | 'check';
export type PackingBag = 'cabin' | 'checked' | 'either' | 'digital' | 'worn';

export interface PackingListItemDto {
  id: string;
  name: string;
  /** essential, recommended, optional, suggestion (needs more trip details) or check (verify before travel). */
  priority: PackingPriority;
  bag: PackingBag;
  /** How many to pack. Null when it depends on trip length we do not know; see `quantity_note`. */
  quantity: number | null;
  quantity_note?: string | undefined;
  /** Why this item is on the list, in plain words. */
  reasons: string[];
  warnings: string[];
  /** False for a suggestion that more trip details would settle. */
  confirmed: boolean;
  /** Present when the item is for one traveller; `number` counts from 1 (adults, then children, then infants). */
  traveller?: { number: number; age_band: 'adult' | 'child' | 'infant' };
}

export interface PackingListDto {
  destination_airport: string;
  /** False until the team has published packing rules; the list is then empty. */
  rules_published: boolean;
  rules_version: number | null;
  item_count: number;
  items: PackingListItemDto[];
  place?: {
    airport_code?: string;
    airport_name?: string;
    city?: string;
    country_code?: string;
    country_name?: string;
  };
  weather?: {
    /** Typical weather for the destination, January (month 1) to December. */
    typical_by_month?: {
      source: string;
      verified_on: string;
      months: Array<{ month: number; max_c: number; min_c: number; rain_mm: number }>;
    };
    forecast?: {
      summary: string;
      days: Array<{ date: string; max_c: number; min_c: number; rain_mm: number }>;
    };
    note?: string;
    attribution?: string;
  };
}

// ---------- how long we keep a booking ----------

/** A booking's data is kept this long after the traveller reaches their last destination. */
export const KEEP_AFTER_ARRIVAL_MS = 24 * 60 * 60 * 1000;
/** If the booking gives no usable time at all, it is kept this long from when it was last sent. */
export const KEEP_WITHOUT_TIMES_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Times in a booking are local to the airport and carry no zone. A time with a zone or offset is
 * read as written; one without is read as UTC, because we hold no timezone for airports. That can
 * be a few hours off, which is acceptable for a deletion deadline. A date alone means end of day.
 */
function whenMs(value: string | undefined): number | null {
  if (!value) return null;
  const s = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? `${s}T23:59:59Z`
    : /(Z|[+-]\d{2}:?\d{2})$/i.test(s)
      ? s
      : `${s.replace(' ', 'T')}Z`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/**
 * When the stored booking must be deleted: 24 hours after the LAST arrival of any leg, so a round
 * trip is kept until the traveller is home. Every departure and arrival is considered and the
 * latest wins, so a missing or wrong arrival time cannot delete data while a flight is still due.
 */
export function retentionDeadline(
  legs: Array<{
    travelDate?: string;
    segments: Array<{ departs?: string; arrives?: string }>;
  }>,
  now: Date,
): Date {
  const times = legs
    .flatMap((l) => {
      const flown = l.segments
        .flatMap((s) => [whenMs(s.arrives), whenMs(s.departs)])
        .filter((t): t is number => t !== null);
      // The date alone (end of day) is only a fallback for a leg that gives no flight times.
      return flown.length > 0 ? flown : [whenMs(l.travelDate)];
    })
    .filter((t): t is number => t !== null);
  return times.length > 0
    ? new Date(Math.max(...times) + KEEP_AFTER_ARRIVAL_MS)
    : new Date(now.getTime() + KEEP_WITHOUT_TIMES_MS);
}
