/**
 * When to look at a flight again. Every provider query costs money, and what changes is not spread
 * evenly: a flight a day away rarely changes, gates and delays appear in the last hours before
 * departure, and the belt number only near arrival. So the gap between two checks depends on where
 * the flight is in its day, and it is never longer than `farMinutes` (FLIGHT_RECONCILE_INTERVAL_MIN).
 *
 *   more than 6 h before departure     farMinutes (the longest gap)
 *   6 h to 3 h before departure        at most 180 min
 *   last 3 h before departure          at most 60 min   (gates, boarding, delays)
 *   in the air                         at most 180 min
 *   last hour before landing and after at most 60 min   (arrival gate, belt)
 *   later than that                    at most 180 min  (until monitoring is released)
 *
 * A gap never runs past the start of the next, busier phase: the check lands on its boundary.
 */
const H = 3_600_000;
const M = 60_000;
/** Block time assumed when the booking carries no arrival. */
const DEFAULT_FLIGHT_HOURS = 3;

export interface ScheduleInput {
  /** The moment the previous check happened (or "now"). */
  from: Date;
  departureAt: Date;
  arrivalAt?: Date | null | undefined;
  /** The longest gap allowed; the same setting that existed before the schedule. */
  farMinutes: number;
}

function arrivalOf(i: ScheduleInput): number {
  const a = i.arrivalAt?.getTime();
  return a !== undefined && Number.isFinite(a) && a > i.departureAt.getTime()
    ? a
    : i.departureAt.getTime() + DEFAULT_FLIGHT_HOURS * H;
}

/** The gap, in minutes, that applies at `from`. */
export function checkIntervalMin(i: ScheduleInput): number {
  const t = i.from.getTime();
  const dep = i.departureAt.getTime();
  const arr = arrivalOf(i);
  let phase: number;
  if (t < dep - 6 * H) phase = i.farMinutes;
  else if (t < dep - 3 * H) phase = 180;
  else if (t < dep) phase = 60;
  else if (t < arr - H) phase = 180;
  else if (t < arr + H) phase = 60;
  else phase = 180;
  return Math.max(1, Math.min(phase, i.farMinutes));
}

/** When to check next: one gap later, but no later than the start of the next phase. */
export function nextCheckAt(i: ScheduleInput): Date {
  const t = i.from.getTime();
  const dep = i.departureAt.getTime();
  const arr = arrivalOf(i);
  let next = t + checkIntervalMin(i) * M;
  for (const boundary of [dep - 6 * H, dep - 3 * H, arr - H]) {
    // A boundary less than 10 minutes away is not worth a call of its own.
    if (boundary > t + 10 * M && boundary < next) next = boundary;
  }
  return new Date(next);
}

/**
 * Data is "current" for a little longer than the gap between checks, so a flight a day away is not
 * called stale just because we are (rightly) not asking about it every hour.
 */
export function staleAfterMinutes(baseMinutes: number, intervalMin: number): number {
  return Math.max(baseMinutes, Math.ceil(intervalMin * 1.5));
}
