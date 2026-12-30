import { createHash } from 'node:crypto';
import tzlookup from 'tz-lookup';

const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/i;

export interface SegmentLike {
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  departs: string;
  arrives?: string;
}

/** Operating carrier and number, tidied so "6E 0202", "6E202" and "202" with carrier 6E agree. */
export function normaliseFlight(airline: string, flightNumber: string) {
  const carrier = airline.trim().toUpperCase();
  let number = flightNumber.replace(/\s+/g, '').toUpperCase();
  if (carrier && number.startsWith(carrier)) number = number.slice(carrier.length);
  number = number.replace(/^0+(?=\d)/, '');
  return { carrier, number };
}

/** A local airport time as "YYYY-MM-DDTHH:mm". A time that carries a zone is converted to UTC first. */
export function minuteKey(value: string): string | null {
  const s = value.trim().replace(' ', 'T');
  if (HAS_ZONE.test(s)) {
    const t = Date.parse(s);
    return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16) : null;
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(s);
  return m ? `${m[1]}T${m[2] ?? '00:00'}` : null;
}

/**
 * The airport's own wall-clock minute, "YYYY-MM-DDTHH:mm". This is what a provider calls the local
 * departure date. A time with no zone already is local. A time with a zone (a "Z" or an offset) is
 * converted with the airport's IANA zone, so 23:30Z on 31 Dec becomes 05:00 on 1 Jan in Delhi. With
 * no airport zone known, an explicit offset keeps its own digits (the sender's local time); a bare
 * "Z" can only be read as UTC, and `localToUtc` already reports that as an unverified basis.
 */
export function localMinuteKey(value: string, zone?: string): string | null {
  const s = value.trim().replace(' ', 'T');
  if (!HAS_ZONE.test(s)) return minuteKey(s);
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return null;
  if (zone) {
    try {
      const off = zoneOffsetMs(t, zone);
      return new Date(t + off).toISOString().slice(0, 16);
    } catch {
      /* fall through to the sender's digits */
    }
  }
  if (/Z$/i.test(s)) return new Date(t).toISOString().slice(0, 16);
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s);
  return m ? `${m[1]}T${m[2]}` : null;
}

/** The stable id of a flight: carrier, number, route and booked local departure. */
export function flightUidOf(seg: SegmentLike, zone?: string): string | null {
  const { carrier, number } = normaliseFlight(seg.airline, seg.flightNumber);
  const dep = localMinuteKey(seg.departs, zone);
  if (!carrier || !number || !seg.from || !seg.to || !dep) return null;
  const raw = `${carrier}|${number}|${seg.from.toUpperCase()}|${seg.to.toUpperCase()}|${dep}`;
  return `FL-${createHash('sha256').update(raw).digest('hex').slice(0, 20)}`;
}

/** The id of a segment inside its booking: leg number and position, such as L1-S2. */
export function segmentIdOf(legNo: number, index: number): string {
  return `L${legNo}-S${index + 1}`;
}

/**
 * Turns an airport-local time into a UTC instant. With a known IANA zone the offset is exact; with
 * none the time is read as UTC and `basis` says so, so nobody mistakes it for a verified time.
 */
export function localToUtc(
  value: string,
  zone?: string,
): { at: Date; basis: 'zone_known' | 'assumed_utc' } | null {
  const s = value.trim().replace(' ', 'T');
  if (HAS_ZONE.test(s)) {
    const t = Date.parse(s);
    return Number.isFinite(t) ? { at: new Date(t), basis: 'zone_known' } : null;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
  if (!m) return null;
  const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0));
  if (!zone) return { at: new Date(asUtc), basis: 'assumed_utc' };
  try {
    const offset = zoneOffsetMs(asUtc, zone);
    // One more pass so a time near a daylight-saving change still lands right.
    return { at: new Date(asUtc - zoneOffsetMs(asUtc - offset, zone)), basis: 'zone_known' };
  } catch {
    return { at: new Date(asUtc), basis: 'assumed_utc' };
  }
}

function zoneOffsetMs(utcMs: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utcMs;
}

/**
 * The IANA time zone of an airport, from where it is. India is one zone. Anywhere else the zone
 * comes from the airport's coordinates (an offline lookup, no network). If the place cannot be
 * resolved the answer is "no zone", and the time stays marked as assumed rather than guessed.
 */
export function zoneForAirport(p: {
  country?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
}): string | undefined {
  if (p.country?.toUpperCase() === 'IN') return 'Asia/Kolkata';
  if (typeof p.latitude !== 'number' || typeof p.longitude !== 'number') return undefined;
  try {
    const zone = tzlookup(p.latitude, p.longitude);
    // Refuse anything this runtime cannot use, so a bad name never reaches a conversion.
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** iata to zone for the airports we could place. */
export function zonesFromPositions(
  positions: Map<string, { country: string; latitude: number; longitude: number }>,
): Map<string, string> {
  const zones = new Map<string, string>();
  for (const [iata, p] of positions) {
    const zone = zoneForAirport(p);
    if (zone) zones.set(iata.toUpperCase(), zone);
  }
  return zones;
}
