import {
  FLIGHT_FIELDS,
  type DataState,
  type DisplayStatus,
  type FlightField,
  type FlightPatch,
  type OperationalStatus,
} from '@izhinga/contracts';

export type Fields = Record<string, string | null>;
export interface SnapshotState {
  fields: Fields;
  fieldTimes: Record<string, string>;
}

const TERMINAL: OperationalStatus[] = ['LANDED', 'CANCELLED', 'DIVERTED'];
export const isTerminal = (s: string | null | undefined) =>
  TERMINAL.includes(s as OperationalStatus);

/**
 * Merges an update into a snapshot, field by field. A field changes only if the update is at least
 * as new as the last report of that field; a field the update leaves out is kept; null clears.
 * Returns what changed and what was ignored as older.
 */
export function applyPatch(
  current: SnapshotState,
  patch: FlightPatch,
  at: Date,
): { next: SnapshotState; changed: FlightField[]; ignored: FlightField[] } {
  const fields: Fields = { ...current.fields };
  const fieldTimes = { ...current.fieldTimes };
  const changed: FlightField[] = [];
  const ignored: FlightField[] = [];
  for (const name of FLIGHT_FIELDS) {
    if (!(name in patch)) continue;
    const value = (patch[name] ?? null) as string | null;
    const seen = fieldTimes[name] ? Date.parse(fieldTimes[name]!) : -Infinity;
    if (at.getTime() < seen) {
      ignored.push(name);
      continue;
    }
    fieldTimes[name] = at.toISOString();
    if (fields[name] !== value) {
      fields[name] = value;
      changed.push(name);
    }
  }
  return { next: { fields, fieldTimes }, changed, ignored };
}

const minutes = (a: string | null | undefined, b: string | null | undefined): number | null => {
  if (!a || !b) return null;
  const d = Math.round((Date.parse(a) - Date.parse(b)) / 60_000);
  return Number.isFinite(d) ? d : null;
};

export interface ViewInput {
  fields: Fields | null;
  bookedDepartureAt: string;
  bookedArrivalAt?: string | null;
  lastCheckedAt: string | null;
  monitoring: 'PENDING' | 'REGISTERING' | 'ACTIVE' | 'DEGRADED' | 'COMPLETED' | 'CANCELLED';
  now: Date;
  staleMinutes: number;
  delayThresholdMin: number;
}

export interface FlightView {
  operational_status: OperationalStatus | null;
  display_status: DisplayStatus;
  data_state: DataState;
  scheduled_departure_at: string;
  scheduled_arrival_at: string | null;
  departure_delay_minutes: number | null;
  arrival_delay_minutes: number | null;
}

/**
 * What the app is shown. A missing value stays null, never zero. "On time" is claimed only when
 * the flight is monitored, the data is current and a time is known; otherwise it is "scheduled".
 */
export function viewOf(input: ViewInput): FlightView {
  const f = input.fields;
  const scheduledDep = f?.scheduled_departure_at ?? input.bookedDepartureAt;
  const scheduledArr = f?.scheduled_arrival_at ?? input.bookedArrivalAt ?? null;
  const op = (f?.operational_status as OperationalStatus | null | undefined) ?? null;

  const depBest = f?.actual_departure_at ?? f?.estimated_departure_at ?? null;
  const arrBest = f?.actual_arrival_at ?? f?.estimated_arrival_at ?? null;
  const rawDep = minutes(depBest, scheduledDep);
  const rawArr = minutes(arrBest, scheduledArr);
  // An early flight is not a negative delay.
  const depDelay = rawDep === null ? null : Math.max(0, rawDep);
  const arrDelay = rawArr === null ? null : Math.max(0, rawArr);

  let data: DataState = 'NOT_AVAILABLE';
  if (f && input.lastCheckedAt) {
    const age = (input.now.getTime() - Date.parse(input.lastCheckedAt)) / 60_000;
    // A final result stays valid after monitoring ends.
    data = isTerminal(op) || age <= input.staleMinutes ? 'CURRENT' : 'STALE';
  }

  let display: DisplayStatus;
  if (!f || !op) display = 'STATUS_PENDING';
  else if (op === 'CANCELLED') display = 'CANCELLED';
  else if (op === 'DIVERTED') display = 'DIVERTED';
  else if (op === 'REDIRECTED') display = 'REDIRECTED';
  else if (op === 'UNKNOWN') display = 'UNKNOWN';
  else if (op === 'LANDED') display = f.actual_arrival_at && f.arrival_gate ? 'ARRIVED' : 'LANDED';
  else if (op === 'ACTIVE') display = 'DEPARTED';
  else if (depDelay !== null && depDelay >= input.delayThresholdMin) display = 'DELAYED';
  else if (
    input.monitoring === 'ACTIVE' &&
    data === 'CURRENT' &&
    (f.estimated_departure_at || f.scheduled_departure_at)
  )
    display = 'ON_TIME';
  else display = 'SCHEDULED';

  return {
    operational_status: op,
    display_status: display,
    data_state: data,
    scheduled_departure_at: scheduledDep,
    scheduled_arrival_at: scheduledArr,
    departure_delay_minutes: depDelay,
    arrival_delay_minutes: arrDelay,
  };
}
