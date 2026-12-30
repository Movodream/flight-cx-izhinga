import { createHash } from 'node:crypto';
import type {
  DataState,
  DisplayStatus,
  MonitoringState,
  OperationalStatus,
} from '@izhinga/contracts';
import type { AirlineTiming } from '@izhinga/contracts';

type Fields = Record<string, string | null>;
export type SourceName = 'CIRIUM' | 'MOCK' | 'BOOKING' | null;

// ------------------------------------------------------------------ local time

/**
 * A UTC instant written on the clock of an airport's time zone, with the offset ("2027-01-01T05:00:00+05:30").
 * Null when the zone is not known: a time with no zone is never shown as a confirmed local time.
 */
export function localIso(
  iso: string | null | undefined,
  zone: string | null | undefined,
): string | null {
  if (!iso || !zone) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'longOffset',
    }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const raw = get('timeZoneName'); // "GMT+05:30", "GMT-03:00" or "GMT"
    const offset = raw === 'GMT' ? '+00:00' : raw.replace('GMT', '');
    if (!/^[+-]\d{2}:\d{2}$/.test(offset)) return null;
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}${offset}`;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ flight view

export interface V2FlightInput {
  fields: Fields | null;
  fieldTimes: Record<string, string> | null;
  source: 'CIRIUM' | 'MOCK' | null;
  lastCheckedAt: string | null;
  sourceUpdatedAt: string | null;
  lastAttemptAt: string | null;
  bookedDepartureAt: string;
  bookedArrivalAt: string | null;
  bookedDepartureTerminal: string | null;
  bookedArrivalTerminal: string | null;
  monitoring: MonitoringState;
  now: Date;
  staleMinutes: number;
  delayThresholdMin: number;
  /** False when the contract does not let us keep showing an answer we already hold. */
  serveCached: boolean;
  departureZone: string | null;
  arrivalZone: string | null;
  timeBasis: 'zone_known' | 'assumed_utc';
}

export type StatusBasis = 'LIVE_PROVIDER' | 'CACHED_PROVIDER' | 'BOOKED_SCHEDULE' | 'UNKNOWN';

export interface FieldSource {
  source: SourceName;
  data_state: DataState;
  observed_at: string | null;
}

export interface V2FlightView {
  operational_status: OperationalStatus | null;
  display_status: DisplayStatus;
  monitoring_state: MonitoringState;
  data_state: DataState;
  status_basis: StatusBasis;
  booked_departure_at: string;
  booked_arrival_at: string | null;
  scheduled_departure_at: string;
  scheduled_arrival_at: string | null;
  estimated_departure_at: string | null;
  estimated_arrival_at: string | null;
  actual_departure_at: string | null;
  actual_arrival_at: string | null;
  actual_runway_departure_at: string | null;
  actual_runway_arrival_at: string | null;
  actual_gate_departure_at: string | null;
  actual_gate_arrival_at: string | null;
  departure_local: string | null;
  arrival_local: string | null;
  departure_timezone: string | null;
  arrival_timezone: string | null;
  time_basis: 'zone_known' | 'assumed_utc';
  departure_delay_minutes: number | null;
  arrival_delay_minutes: number | null;
  departure_terminal: string | null;
  arrival_terminal: string | null;
  departure_gate: string | null;
  arrival_gate: string | null;
  baggage_claim: string | null;
  diverted_to: string | null;
  source: SourceName;
  source_updated_at: string | null;
  last_checked_at: string | null;
  data_provenance: {
    schedule_source: SourceName;
    live_status_source: SourceName;
    last_successful_fetch_at: string | null;
    last_provider_attempt_at: string | null;
    field_sources: Record<string, FieldSource>;
  };
}

const lateBy = (best: string | null, scheduled: string | null): number | null => {
  if (!best || !scheduled) return null;
  const d = Math.round((Date.parse(best) - Date.parse(scheduled)) / 60_000);
  // An early flight is not a negative delay. A missing time is unknown, never zero.
  return Number.isFinite(d) ? Math.max(0, d) : null;
};

const SOURCE_FIELDS = [
  'scheduled_departure_at',
  'scheduled_arrival_at',
  'operational_status',
  'departure_terminal',
  'arrival_terminal',
  'departure_gate',
  'arrival_gate',
  'baggage_claim',
] as const;

/**
 * The V2 view of one flight. Never calls a provider. A verified cancellation, diversion or landing
 * is kept even when old (and labelled by `data_state`); a delay or "on time" is shown only from a
 * fresh verified estimate; an answer that is no longer fresh gives STATUS_PENDING with the
 * last-known values still returned. No estimate is never "on time" and never a zero delay.
 */
export function viewV2(i: V2FlightInput): V2FlightView {
  const usable =
    i.serveCached && i.fields !== null && i.lastCheckedAt !== null && i.source !== null;
  const f: Fields | null = usable ? i.fields : null;
  const times = usable ? (i.fieldTimes ?? {}) : {};
  const op = (f?.operational_status as OperationalStatus | null | undefined) ?? null;

  let data: DataState = 'NOT_AVAILABLE';
  if (f && i.lastCheckedAt) {
    const age = (i.now.getTime() - Date.parse(i.lastCheckedAt)) / 60_000;
    data = age <= i.staleMinutes ? 'CURRENT' : 'STALE';
  }

  const s = (k: string) => (f?.[k] ?? null) as string | null;
  const scheduledDep = s('scheduled_departure_at') ?? i.bookedDepartureAt;
  const scheduledArr = s('scheduled_arrival_at') ?? i.bookedArrivalAt;
  const depBest = s('actual_departure_at') ?? s('estimated_departure_at');
  const arrBest = s('actual_arrival_at') ?? s('estimated_arrival_at');
  const depDelay = lateBy(depBest, scheduledDep);
  const arrDelay = lateBy(arrBest, scheduledArr);
  const hasEstimate = s('estimated_departure_at') !== null || s('actual_departure_at') !== null;

  let display: DisplayStatus;
  if (!f || !op) display = 'STATUS_PENDING';
  else if (op === 'CANCELLED' || op === 'DIVERTED' || op === 'REDIRECTED') display = op;
  else if (op === 'LANDED') display = s('actual_gate_arrival_at') ? 'ARRIVED' : 'LANDED';
  else if (data !== 'CURRENT') display = 'STATUS_PENDING';
  else if (op === 'ACTIVE') display = 'DEPARTED';
  else if (op === 'UNKNOWN') display = 'UNKNOWN';
  else if (depDelay !== null && depDelay >= i.delayThresholdMin) display = 'DELAYED';
  else if (hasEstimate && depDelay !== null) display = 'ON_TIME';
  else display = 'SCHEDULED';

  const basis: StatusBasis = !f
    ? 'BOOKED_SCHEDULE'
    : data === 'CURRENT'
      ? 'LIVE_PROVIDER'
      : 'CACHED_PROVIDER';

  const fromProvider = (k: string) => f !== null && f[k] !== undefined && f[k] !== null;
  const fieldSources: Record<string, FieldSource> = {};
  for (const k of SOURCE_FIELDS) {
    if (fromProvider(k)) {
      fieldSources[k] = { source: i.source, data_state: data, observed_at: times[k] ?? null };
      continue;
    }
    const booked =
      k === 'scheduled_departure_at' ||
      k === 'scheduled_arrival_at' ||
      (k === 'departure_terminal' && i.bookedDepartureTerminal !== null) ||
      (k === 'arrival_terminal' && i.bookedArrivalTerminal !== null);
    fieldSources[k] = {
      source: booked ? 'BOOKING' : null,
      data_state: 'NOT_AVAILABLE',
      observed_at: null,
    };
  }

  return {
    operational_status: op,
    display_status: display,
    monitoring_state: i.monitoring,
    data_state: data,
    status_basis: basis,
    booked_departure_at: i.bookedDepartureAt,
    booked_arrival_at: i.bookedArrivalAt,
    scheduled_departure_at: scheduledDep,
    scheduled_arrival_at: scheduledArr,
    estimated_departure_at: s('estimated_departure_at'),
    estimated_arrival_at: s('estimated_arrival_at'),
    actual_departure_at: s('actual_departure_at'),
    actual_arrival_at: s('actual_arrival_at'),
    actual_runway_departure_at: s('actual_runway_departure_at'),
    actual_runway_arrival_at: s('actual_runway_arrival_at'),
    actual_gate_departure_at: s('actual_gate_departure_at'),
    actual_gate_arrival_at: s('actual_gate_arrival_at'),
    departure_local: i.timeBasis === 'zone_known' ? localIso(scheduledDep, i.departureZone) : null,
    arrival_local: i.timeBasis === 'zone_known' ? localIso(scheduledArr, i.arrivalZone) : null,
    departure_timezone: i.timeBasis === 'zone_known' ? i.departureZone : null,
    arrival_timezone: i.timeBasis === 'zone_known' ? i.arrivalZone : null,
    time_basis: i.timeBasis,
    departure_delay_minutes: depDelay,
    arrival_delay_minutes: arrDelay,
    departure_terminal: s('departure_terminal') ?? i.bookedDepartureTerminal,
    arrival_terminal: s('arrival_terminal') ?? i.bookedArrivalTerminal,
    departure_gate: s('departure_gate'),
    arrival_gate: s('arrival_gate'),
    baggage_claim: s('baggage_claim'),
    diverted_to: s('diverted_to'),
    source: f ? i.source : null,
    source_updated_at: f ? i.sourceUpdatedAt : null,
    last_checked_at: f ? i.lastCheckedAt : null,
    data_provenance: {
      schedule_source: f && s('scheduled_departure_at') ? i.source : 'BOOKING',
      live_status_source: f ? i.source : null,
      last_successful_fetch_at: f ? i.lastCheckedAt : null,
      last_provider_attempt_at: i.lastAttemptAt,
      field_sources: fieldSources,
    },
  };
}

// ------------------------------------------------------------------ provider status

export type ProviderStatus =
  'AVAILABLE' | 'DEGRADED' | 'UNAVAILABLE' | 'DISABLED' | 'NOT_CONFIGURED' | 'NOT_REQUIRED';

/**
 * The provider's state for one booking, as a single word. Per-flight `data_state` stays the
 * authority; this only tells the app whether live data is on at all.
 */
export function providerStatusOf(input: {
  provider: 'mock' | 'cirium' | 'none';
  configured: boolean;
  monitoringEnabled: boolean;
  killSwitch: boolean;
  bookingCancelled: boolean;
  flights: Array<{ monitoring: MonitoringState; data: DataState; display: DisplayStatus }>;
}): ProviderStatus {
  if (input.provider === 'none' || !input.configured) return 'NOT_CONFIGURED';
  if (!input.monitoringEnabled || input.killSwitch) return 'DISABLED';
  if (input.bookingCancelled) return 'NOT_REQUIRED';
  const open = input.flights.filter(
    (f) => f.display !== 'LANDED' && f.display !== 'ARRIVED' && f.display !== 'CANCELLED',
  );
  if (open.length === 0) return 'NOT_REQUIRED';
  const live = open.filter((f) => f.data === 'CURRENT').length;
  const waiting = open.filter((f) => f.monitoring === 'PENDING').length;
  if (waiting === open.length) return 'AVAILABLE';
  if (live === 0 && open.some((f) => f.monitoring === 'DEGRADED' || f.data === 'STALE'))
    return 'UNAVAILABLE';
  if (open.some((f) => f.monitoring === 'DEGRADED' || f.data === 'STALE')) return 'DEGRADED';
  return 'AVAILABLE';
}

// ------------------------------------------------------------------ passengers

export const passengerId = (n: number) => `PAX${String(n).padStart(2, '0')}`;
export const passengerIds = (count: number): string[] =>
  Array.from({ length: Math.max(0, count) }, (_, k) => passengerId(k + 1));

// ------------------------------------------------------------------ boarding passes

export interface PassInput {
  id: string;
  passengerId?: string | undefined;
  contentType: string;
  createdAt: Date;
}

export type PassStatus =
  | 'NOT_AVAILABLE'
  | 'PENDING'
  | 'PROCESSING'
  | 'AVAILABLE'
  | 'PARTIALLY_AVAILABLE'
  | 'FAILED'
  | 'INVALIDATED'
  | 'NOT_APPLICABLE';

export interface BoardingPassView {
  status: PassStatus;
  total_required: number;
  total_available: number;
  passengers: Array<{
    passenger_id: string;
    status: PassStatus;
    document_id: string | null;
    document_url: string | null;
    mime_type: string | null;
    updated_at: string | null;
  }>;
}

export const documentUrlOf = (documentId: string) =>
  `/api/v1/flight/documents/${documentId}/download`;

/**
 * Which pass belongs to which traveller. A pass counts for a traveller only when staff named the
 * traveller on it, or when the leg has one traveller. A pass that cannot be matched is not counted
 * for anybody: it is never guessed.
 */
export function passMapping(passengers: string[], passes: PassInput[]): Map<string, PassInput> {
  const byPax = new Map<string, PassInput>();
  for (const p of passes) {
    const target =
      p.passengerId && passengers.includes(p.passengerId)
        ? p.passengerId
        : passengers.length === 1
          ? passengers[0]
          : undefined;
    if (target) byPax.set(target, p);
  }
  return byPax;
}

export function boardingPassView(input: {
  passengers: string[];
  passes: PassInput[];
  checkedIn: ReadonlySet<string>;
}): BoardingPassView {
  const byPax = passMapping(input.passengers, input.passes);
  const rows = input.passengers.map((id) => {
    const p = byPax.get(id);
    if (p) {
      return {
        passenger_id: id,
        status: 'AVAILABLE' as PassStatus,
        document_id: p.id,
        document_url: documentUrlOf(p.id),
        mime_type: p.contentType,
        updated_at: p.createdAt.toISOString(),
      };
    }
    return {
      passenger_id: id,
      status: (input.checkedIn.has(id) ? 'PENDING' : 'NOT_AVAILABLE') as PassStatus,
      document_id: null,
      document_url: null,
      mime_type: null,
      updated_at: null,
    };
  });
  const available = rows.filter((r) => r.status === 'AVAILABLE').length;
  const required = input.passengers.length;
  let status: PassStatus;
  if (required === 0) status = 'NOT_APPLICABLE';
  else if (available === required) status = 'AVAILABLE';
  else if (available > 0) status = 'PARTIALLY_AVAILABLE';
  else status = rows.some((r) => r.status === 'PENDING') ? 'PENDING' : 'NOT_AVAILABLE';
  return { status, total_required: required, total_available: available, passengers: rows };
}

// ------------------------------------------------------------------ web check-in

export type CheckinAvailability =
  'NOT_OPEN' | 'EXPECTED_OPEN' | 'OPEN' | 'CLOSED' | 'NOT_SUPPORTED' | 'UNKNOWN';
export type CheckinCompletion =
  'NOT_STARTED' | 'IN_PROGRESS' | 'PARTIALLY_COMPLETED' | 'COMPLETED' | 'FAILED' | 'NOT_APPLICABLE';

export interface WebCheckinView {
  availability: CheckinAvailability;
  availability_basis: 'AIRLINE_CONFIRMED' | 'AIRLINE_RULE' | 'NONE';
  opens_at: string | null;
  closes_at: string | null;
  completion_status: CheckinCompletion;
  check_in_url: string | null;
  eligible_passengers: number;
  checked_in_passengers: number;
  pending_passengers: number;
  passengers: Array<{
    passenger_id: string;
    status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'NOT_ELIGIBLE';
    updated_at: string | null;
  }>;
}

/**
 * Check-in for one segment. Opening and closing come from the airline's saved rule, so they are an
 * estimate (EXPECTED_OPEN), never an airline confirmation. A traveller counts as checked in only on
 * evidence we hold: the staff-completed task, or a boarding pass for that traveller. Opening the
 * airline's page proves nothing, and a booking with no travellers is not "completed".
 */
export function webCheckinView(input: {
  passengers: string[];
  ticketed: boolean;
  bookingCancelled: boolean;
  international: boolean;
  airline: string;
  timing: AirlineTiming | undefined;
  scheduledDepartureAt: string;
  timeBasis: 'zone_known' | 'assumed_utc';
  job: { status: 'waiting' | 'completed' | 'cancelled'; finishedAt?: Date | undefined } | null;
  passPassengers: ReadonlySet<string>;
  now: Date;
  linkPath: string | null;
}): WebCheckinView {
  const eligible = input.bookingCancelled || !input.ticketed ? [] : input.passengers;
  const done = new Set<string>();
  const jobDone = input.job?.status === 'completed';
  for (const id of eligible) if (jobDone || input.passPassengers.has(id)) done.add(id);

  const rule = input.international ? input.timing?.international : input.timing?.domestic;
  let availability = 'UNKNOWN' as CheckinAvailability;
  let basis: WebCheckinView['availability_basis'] = 'NONE';
  let opens: string | null = null;
  let closes: string | null = null;
  if (eligible.length === 0 || input.timing?.autoCheckin) {
    availability = 'NOT_SUPPORTED';
  } else if (rule && input.timeBasis === 'zone_known') {
    const dep = Date.parse(input.scheduledDepartureAt);
    const closeMs = dep - rule.closesMinutesBefore * 60_000;
    const openMs = rule.opensMinutesBefore === null ? null : dep - rule.opensMinutesBefore * 60_000;
    opens = openMs === null ? null : new Date(openMs).toISOString();
    closes = new Date(closeMs).toISOString();
    basis = 'AIRLINE_RULE';
    const now = input.now.getTime();
    availability =
      now >= closeMs ? 'CLOSED' : openMs !== null && now < openMs ? 'NOT_OPEN' : 'EXPECTED_OPEN';
  }

  const completion: CheckinCompletion =
    eligible.length === 0
      ? 'NOT_APPLICABLE'
      : done.size === eligible.length
        ? 'COMPLETED'
        : done.size > 0
          ? 'PARTIALLY_COMPLETED'
          : 'NOT_STARTED';

  const pending = Math.max(0, eligible.length - done.size);
  const canLink =
    input.linkPath !== null &&
    pending > 0 &&
    (availability === 'EXPECTED_OPEN' || availability === 'OPEN');
  return {
    availability,
    availability_basis: basis,
    opens_at: opens,
    closes_at: closes,
    completion_status: completion,
    check_in_url: canLink ? input.linkPath : null,
    eligible_passengers: eligible.length,
    checked_in_passengers: done.size,
    pending_passengers: pending,
    passengers: input.passengers.map((id) => {
      if (!eligible.includes(id)) {
        return {
          passenger_id: id,
          status: 'NOT_ELIGIBLE' as const,
          updated_at: null,
        };
      }
      return done.has(id)
        ? {
            passenger_id: id,
            status: 'COMPLETED' as const,
            updated_at: jobDone ? (input.job?.finishedAt?.toISOString() ?? null) : null,
          }
        : {
            passenger_id: id,
            status: 'PENDING' as const,
            updated_at: null,
          };
    }),
  };
}

// ------------------------------------------------------------------ activities

export interface ActivityDraft {
  key: string;
  type: string;
  segment_id: string | null;
  passenger_id: string | null;
  status: 'COMPLETED' | 'PENDING' | 'FAILED' | 'INVALIDATED';
  source: 'IZHINGA' | 'AIRLINE' | 'CIRIUM' | 'MOCK';
  occurred_at: Date;
  metadata?: Record<string, string | null>;
}

/** Newest first, at most `limit`, each with a stable id made from its own key. */
export function activityList(drafts: ActivityDraft[], limit = 50) {
  return [...drafts]
    .sort((a, b) => b.occurred_at.getTime() - a.occurred_at.getTime() || a.key.localeCompare(b.key))
    .slice(0, limit)
    .map((d) => ({
      activity_id: `ACT-${createHash('sha256').update(d.key).digest('hex').slice(0, 12).toUpperCase()}`,
      segment_id: d.segment_id,
      type: d.type,
      passenger_id: d.passenger_id,
      source: d.source,
      occurred_at: d.occurred_at.toISOString(),
      ...(d.metadata ? { metadata: d.metadata } : {}),
    }));
}

// ------------------------------------------------------------------ next action

export interface NextActionSegment {
  segment_id: string;
  display_status: DisplayStatus;
  data_state: DataState;
  departure_gate: string | null;
  /** The departure airport's IANA zone; the text of an action shows times in it, never UTC. */
  departure_timezone?: string | null;
  baggage_claim: string | null;
  /** When the departure gate last changed, if it did. */
  gate_changed_at: Date | null;
  checkin: WebCheckinView;
  pass: BoardingPassView;
}

export interface NextAction {
  type: string;
  segment_id: string | null;
  passenger_id: string | null;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  description: string;
  action_url: string | null;
}

const FINISHED: DisplayStatus[] = [
  'DEPARTED',
  'LANDED',
  'ARRIVED',
  'CANCELLED',
  'DIVERTED',
  'REDIRECTED',
];

/**
 * One action, from a fixed order. A cancelled booking or a verified disruption comes first, then a
 * recent gate change, then the earliest unfinished segment's own step. Nothing is marked done
 * because it was shown. Tie: earlier segment, then lower passenger id. Null when nothing is valid.
 */
/** "Web check-in is expected to open at 2026-12-30 05:00 (Asia/Kolkata)." Never a bare UTC time. */
function opensText(opensAt: string | null, zone: string | null | undefined): string {
  const local = localIso(opensAt, zone);
  if (!local || !zone) return 'Web check-in opens later.';
  return `Web check-in is expected to open at ${local.slice(0, 10)} ${local.slice(11, 16)} (${zone}).`;
}

export function nextActionOf(input: {
  bookingCancelled: boolean;
  segments: NextActionSegment[];
  now: Date;
  gateWindowMinutes?: number;
}): NextAction | null {
  const support = (segment: string | null, title: string, description: string): NextAction => ({
    type: 'CONTACT_SUPPORT',
    segment_id: segment,
    passenger_id: null,
    priority: 'HIGH',
    title,
    description,
    action_url: null,
  });
  if (input.bookingCancelled) {
    return support(
      null,
      'Booking cancelled',
      'This booking was cancelled. Contact support for help or a refund.',
    );
  }
  const disrupted = input.segments.find((s) =>
    ['CANCELLED', 'DIVERTED', 'REDIRECTED'].includes(s.display_status),
  );
  if (disrupted) {
    return support(
      disrupted.segment_id,
      disrupted.display_status === 'CANCELLED' ? 'Flight cancelled' : 'Flight changed',
      'The airline reported a serious change to this flight. Contact support for help.',
    );
  }
  const windowMs = (input.gateWindowMinutes ?? 120) * 60_000;
  const gate = input.segments.find(
    (s) =>
      s.gate_changed_at !== null &&
      s.departure_gate !== null &&
      s.data_state === 'CURRENT' &&
      !FINISHED.includes(s.display_status) &&
      input.now.getTime() - s.gate_changed_at.getTime() <= windowMs,
  );
  if (gate) {
    return {
      type: 'VIEW_UPDATED_GATE',
      segment_id: gate.segment_id,
      passenger_id: null,
      priority: 'HIGH',
      title: 'Gate updated',
      description: `The departure gate is now ${gate.departure_gate}.`,
      action_url: null,
    };
  }
  for (const s of input.segments) {
    const landed = s.display_status === 'LANDED' || s.display_status === 'ARRIVED';
    if (landed) {
      if (s.baggage_claim && s.data_state === 'CURRENT') {
        return {
          type: 'VIEW_BAGGAGE_INFORMATION',
          segment_id: s.segment_id,
          passenger_id: null,
          priority: 'MEDIUM',
          title: 'Collect your baggage',
          description: `Baggage belt ${s.baggage_claim}.`,
          action_url: null,
        };
      }
      continue;
    }
    if (FINISHED.includes(s.display_status)) continue;
    const c = s.checkin;
    const firstPending = c.passengers.find((p) => p.status === 'PENDING')?.passenger_id ?? null;
    if (
      c.pending_passengers > 0 &&
      (c.availability === 'EXPECTED_OPEN' || c.availability === 'OPEN')
    ) {
      return {
        type: 'COMPLETE_WEB_CHECK_IN',
        segment_id: s.segment_id,
        passenger_id: firstPending,
        priority: 'HIGH',
        title: 'Complete web check-in',
        description:
          c.availability === 'OPEN'
            ? 'Web check-in is open.'
            : 'Web check-in should be open by the airline\u2019s usual timing. Confirm on the airline site.',
        action_url: c.check_in_url,
      };
    }
    if (c.pending_passengers > 0 && c.availability === 'NOT_OPEN') {
      return {
        type: 'WAIT_FOR_CHECK_IN',
        segment_id: s.segment_id,
        passenger_id: null,
        priority: 'LOW',
        title: 'Check-in opens later',
        description: opensText(c.opens_at, s.departure_timezone),
        action_url: null,
      };
    }
    const waiting = c.passengers.find((p) => p.status === 'COMPLETED');
    if (waiting && s.pass.status !== 'AVAILABLE' && s.pass.status !== 'NOT_APPLICABLE') {
      const missing = s.pass.passengers.find(
        (p) =>
          p.status !== 'AVAILABLE' &&
          c.passengers.find((q) => q.passenger_id === p.passenger_id)?.status === 'COMPLETED',
      );
      if (missing) {
        return {
          type: 'GET_BOARDING_PASS',
          segment_id: s.segment_id,
          passenger_id: missing.passenger_id,
          priority: 'MEDIUM',
          title: 'Boarding pass on its way',
          description:
            'You are checked in, but the boarding pass is not ready yet. Contact support if it is late.',
          action_url: null,
        };
      }
    }
    const ready = s.pass.passengers.find((p) => p.status === 'AVAILABLE');
    if (ready) {
      return {
        type: 'VIEW_BOARDING_PASS',
        segment_id: s.segment_id,
        passenger_id: ready.passenger_id,
        priority: 'MEDIUM',
        title: 'View boarding pass',
        description: 'Your boarding pass is ready.',
        action_url: ready.document_url,
      };
    }
  }
  return null;
}

// ------------------------------------------------------------------ wire shape

const LIVE_SOURCE_FIELDS = [
  'operational_status',
  'departure_gate',
  'arrival_gate',
  'baggage_claim',
];

/**
 * One flight as the app receives it, grouped by what the screen shows: status, departure, arrival,
 * where the data came from, web check-in and boarding pass. What the app already holds from its own
 * booking (flight number, airports, booked times, baggage allowance) is not repeated; `segment_id`
 * is the key that ties a flight to that booking data.
 */
export function wireFlight(
  segmentId: string,
  view: V2FlightView,
  checkin: WebCheckinView,
  pass: BoardingPassView,
) {
  const prov = view.data_provenance;
  const depTz = view.departure_timezone;
  const arrTz = view.arrival_timezone;
  return {
    segment_id: segmentId,
    status: {
      display: view.display_status,
      operational: view.operational_status,
      data_state: view.data_state,
      basis: view.status_basis,
      monitoring: view.monitoring_state,
    },
    departure: {
      scheduled_at: view.scheduled_departure_at,
      estimated_at: view.estimated_departure_at,
      actual_runway_at: view.actual_runway_departure_at,
      actual_gate_at: view.actual_gate_departure_at,
      scheduled_local: view.departure_local,
      estimated_local: localIso(view.estimated_departure_at, depTz),
      actual_runway_local: localIso(view.actual_runway_departure_at, depTz),
      actual_gate_local: localIso(view.actual_gate_departure_at, depTz),
      timezone: depTz,
      terminal: view.departure_terminal,
      gate: view.departure_gate,
      delay_minutes: view.departure_delay_minutes,
    },
    arrival: {
      scheduled_at: view.scheduled_arrival_at,
      estimated_at: view.estimated_arrival_at,
      actual_runway_at: view.actual_runway_arrival_at,
      actual_gate_at: view.actual_gate_arrival_at,
      scheduled_local: view.arrival_local,
      estimated_local: localIso(view.estimated_arrival_at, arrTz),
      actual_runway_local: localIso(view.actual_runway_arrival_at, arrTz),
      actual_gate_local: localIso(view.actual_gate_arrival_at, arrTz),
      timezone: arrTz,
      terminal: view.arrival_terminal,
      gate: view.arrival_gate,
      baggage_claim: view.baggage_claim,
      delay_minutes: view.arrival_delay_minutes,
    },
    diverted_to: view.diverted_to,
    time_basis: view.time_basis,
    data_provenance: {
      schedule_source: prov.schedule_source,
      live_status_source: prov.live_status_source,
      last_successful_fetch_at: prov.last_successful_fetch_at,
      last_provider_attempt_at: prov.last_provider_attempt_at,
      field_sources: Object.fromEntries(
        Object.entries(prov.field_sources).filter(([k]) => LIVE_SOURCE_FIELDS.includes(k)),
      ),
    },
    web_check_in: {
      availability: checkin.availability,
      availability_basis: checkin.availability_basis,
      completion_status: checkin.completion_status,
      window: {
        opens_at: checkin.opens_at,
        closes_at: checkin.closes_at,
        opens_local: localIso(checkin.opens_at, depTz),
        closes_local: localIso(checkin.closes_at, depTz),
      },
      check_in_url: checkin.check_in_url,
      counts: {
        eligible: checkin.eligible_passengers,
        checked_in: checkin.checked_in_passengers,
        pending: checkin.pending_passengers,
      },
      passengers: checkin.passengers,
    },
    boarding_pass: {
      status: pass.status,
      counts: { required: pass.total_required, available: pass.total_available },
      passengers: pass.passengers,
    },
  };
}
