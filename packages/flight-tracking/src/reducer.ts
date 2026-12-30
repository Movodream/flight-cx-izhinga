import {
  FLIGHT_FIELDS,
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
