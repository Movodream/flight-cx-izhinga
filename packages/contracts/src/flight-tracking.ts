import { z } from 'zod';

/** FLT-06: the booking, and optionally one segment of it. */
export const statusQuerySchema = z.object({
  izhinga_booking_id: z.string().trim().min(1).max(64),
  segment_id: z.string().trim().min(1).max(80).optional(),
  /** Accepted for older callers. There is one answer; any other version is refused. */
  response_version: z.literal('2').optional(),
});

export const OPERATIONAL_STATUSES = [
  'SCHEDULED',
  'ACTIVE',
  'LANDED',
  'CANCELLED',
  'DIVERTED',
  'REDIRECTED',
  'UNKNOWN',
] as const;
export type OperationalStatus = (typeof OPERATIONAL_STATUSES)[number];

export type DisplayStatus =
  | 'STATUS_PENDING'
  | 'SCHEDULED'
  | 'ON_TIME'
  | 'DELAYED'
  | 'DEPARTED'
  | 'LANDED'
  | 'ARRIVED'
  | 'CANCELLED'
  | 'DIVERTED'
  | 'REDIRECTED'
  | 'UNKNOWN';

export type MonitoringState =
  'PENDING' | 'REGISTERING' | 'ACTIVE' | 'DEGRADED' | 'COMPLETED' | 'CANCELLED';
export type DataState = 'NOT_AVAILABLE' | 'CURRENT' | 'STALE';

/** The fields a flight update can carry. Times are ISO UTC. Omitted = unchanged, null = cleared. */
const isoOrNull = z.iso.datetime().nullable();
const textOrNull = z.string().trim().max(16).nullable();
export const flightPatchSchema = z
  .object({
    operational_status: z.enum(OPERATIONAL_STATUSES),
    scheduled_departure_at: isoOrNull,
    estimated_departure_at: isoOrNull,
    actual_departure_at: isoOrNull,
    scheduled_arrival_at: isoOrNull,
    estimated_arrival_at: isoOrNull,
    actual_arrival_at: isoOrNull,
    actual_runway_departure_at: isoOrNull,
    actual_runway_arrival_at: isoOrNull,
    actual_gate_departure_at: isoOrNull,
    actual_gate_arrival_at: isoOrNull,
    departure_terminal: textOrNull,
    departure_gate: textOrNull,
    arrival_terminal: textOrNull,
    arrival_gate: textOrNull,
    baggage_claim: textOrNull,
    diverted_to: z.string().trim().length(3).nullable(),
  })
  .partial()
  .strict();
export type FlightPatch = z.infer<typeof flightPatchSchema>;
export type FlightField = keyof FlightPatch;
export const FLIGHT_FIELDS = Object.keys(flightPatchSchema.shape) as FlightField[];

export const EVENT_TYPES = [
  'PRE_DEPARTURE_STATUS',
  'DEPARTURE_DELAY',
  'ARRIVAL_DELAY',
  'DEPARTURE_GATE',
  'ARRIVAL_GATE',
  'BAGGAGE',
  'TIME_ADJUSTMENT',
  'EN_ROUTE',
  'LANDED',
  'CANCELLED',
  'DIVERTED',
  'EQUIPMENT_ADJUSTMENT',
  'UNKNOWN',
] as const;

/**
 * The event our own code works with. It is NOT Cirium's wire format: each provider adapter turns
 * its callback into this shape.
 */
export const canonicalEventSchema = z.object({
  provider: z.enum(['mock', 'cirium']),
  /** The provider's own event id, when it gives one. */
  event_id: z.string().trim().min(1).max(120).optional(),
  event_type: z.enum(EVENT_TYPES),
  provider_rule_id: z.string().trim().min(1).max(120).optional(),
  provider_flight_id: z.string().trim().min(1).max(120).optional(),
  /** Our own flight id. Accepted only when the rule or provider flight id agrees. */
  flight_uid: z.string().trim().min(1).max(40).optional(),
  source_event_at: z.iso.datetime(),
  patch: flightPatchSchema,
  /**
   * The sender could not be proven, so nothing in the body may be used. It only says "something
   * changed on this rule"; the real data is then fetched from the provider directly.
   */
  refresh_only: z.boolean().optional(),
});
export type CanonicalEvent = z.infer<typeof canonicalEventSchema>;

export const MAX_WEBHOOK_BYTES = 64 * 1024;
