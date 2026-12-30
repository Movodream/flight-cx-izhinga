import { airportPositionsRef } from '@izhinga/database';
import { zonesFromPositions } from '@izhinga/flight-tracking';

// Airports do not move: a found zone is kept for an hour, an unknown one for two minutes.
const FOUND_MS = 3_600_000;
const MISSING_MS = 120_000;
const KEY = Symbol.for('izhinga.airport-zones');
type Entry = { zone: string | null; until: number };
type Holder = { [KEY]?: Map<string, Entry> };

/** iata to IANA time zone for the given airports, worked out from their positions. */
export async function airportZones(codes: string[]): Promise<Map<string, string>> {
  const cache = ((globalThis as Holder)[KEY] ??= new Map<string, Entry>());
  const now = Date.now();
  const unique = [...new Set(codes.map((c) => c.toUpperCase()))];
  const need = unique.filter((c) => (cache.get(c)?.until ?? 0) <= now);
  if (need.length > 0) {
    const found = zonesFromPositions(await airportPositionsRef(need));
    for (const c of need) {
      const zone = found.get(c) ?? null;
      cache.set(c, { zone, until: now + (zone ? FOUND_MS : MISSING_MS) });
    }
  }
  const out = new Map<string, string>();
  for (const c of unique) {
    const zone = cache.get(c)?.zone;
    if (zone) out.set(c, zone);
  }
  return out;
}
