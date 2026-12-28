import { COUNTRY_TIME_ZONE, zoneOffsetMinutes } from '@izhinga/contracts';
import type { FlightBookingLeg } from '@izhinga/database';

export interface CurrentAirport {
  iata: string;
  reason: 'before_departure' | 'landed';
  /** The leg whose flight landed last. Present when the reason is "landed". */
  afterLegNo?: number;
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/;

/** A local clock time at an airport as a real instant, using the airport country's time zone. */
export function instant(local: string | undefined, country: string | undefined, endOfDay = false) {
  const m = local ? LOCAL.exec(local) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const asUtc = endOfDay
    ? Date.UTC(y, mo - 1, d + 1, 0, 0)
    : Date.UTC(y, mo - 1, d, Number(m[4] ?? 0), Number(m[5] ?? 0));
  const zone = country ? COUNTRY_TIME_ZONE[country] : undefined;
  const offset = zone ? zoneOffsetMinutes(zone, asUtc) : null;
  return asUtc - (offset ?? 0) * 60_000;
}

/**
 * Where the customer is now: the airport of the latest flight that has landed, or the origin of the
 * first flight when nothing has landed yet. A flight with no arrival time counts as landed once its
 * departure day has ended. `countryOf` maps an airport code to its country code.
 */
export function currentAirport(
  legs: FlightBookingLeg[],
  nowMs: number,
  countryOf: (iata: string) => string | undefined,
): CurrentAirport | null {
  const ordered = legs
    .map((l, i) => ({ l, no: l.legNo ?? (l.journeyLeg === 'RETURN' ? 2 : i + 1) }))
    .sort((a, b) => a.no - b.no);
  const first = ordered[0]?.l.segments[0];
  if (!first) return null;
  let landed: CurrentAirport | null = null;
  for (const { l, no } of ordered) {
    for (const s of l.segments) {
      const at = instant(s.arrives, countryOf(s.to)) ?? instant(s.departs, countryOf(s.from), true);
      if (at !== null && at <= nowMs) landed = { iata: s.to, reason: 'landed', afterLegNo: no };
    }
  }
  return landed ?? { iata: first.from, reason: 'before_departure' };
}
