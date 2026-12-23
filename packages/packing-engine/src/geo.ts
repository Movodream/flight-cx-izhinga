import type { ContextValue, FieldInput, Scalar, TripContext } from './types';

/**
 * Pure geography and climate logic. It contains no place data: every fact it produces comes from
 * the reference records the caller passes in, and is labelled "derived" with its source.
 */

export interface AirportRef {
  iata: string;
  name: string;
  latitude: number;
  longitude: number;
  elevationM?: number | undefined;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** ISO 3166-2, for example IN-MH. */
  subdivision?: string | undefined;
  municipality?: string | undefined;
}

export interface CountryRef {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  region?: string | undefined;
  subregion?: string | undefined;
}

export interface MonthlyClimate {
  /** Typical daytime high, °C. */
  tMaxC: number;
  /** Typical night low, °C. */
  tMinC: number;
  /** Typical rainfall for the month, mm. */
  rainMm: number;
}

/** Entered and verified by the team. Never generated. */
export interface ClimateProfile {
  /** January to December. */
  months: MonthlyClimate[];
  /** Months (1 to 12) the team marks as the wet season, if they use that idea locally. */
  wetMonths?: number[] | undefined;
  source: string;
  /** YYYY-MM-DD. */
  verifiedOn: string;
  /** YYYY-MM-DD. After this the profile is stale and counts as unknown. */
  validUntil?: string | undefined;
}

export interface ElectricalProfile {
  plugTypes: string[];
  voltageV: number;
  frequencyHz?: number | undefined;
  source: string;
  verifiedOn: string;
  validUntil?: string | undefined;
}

export interface GeoRefs {
  airport?: AirportRef | undefined;
  country?: CountryRef | undefined;
  climate?: ClimateProfile | undefined;
  electrical?: ElectricalProfile | undefined;
}

const TROPIC = 23.4366;
const POLAR_CIRCLE = 66.5634;

export function hemisphereOf(latitude: number): 'north' | 'south' | undefined {
  // Exactly on the equator belongs to neither.
  return latitude > 0 ? 'north' : latitude < 0 ? 'south' : undefined;
}

export function latitudeBandOf(latitude: number): 'tropical' | 'temperate' | 'polar' {
  const a = Math.abs(latitude);
  return a < TROPIC ? 'tropical' : a < POLAR_CIRCLE ? 'temperate' : 'polar';
}

/**
 * Meteorological season by hemisphere. Returned only outside the tropics: near the equator the
 * year is wet and dry, not spring to winter, so December does not mean winter there.
 */
export function temperateSeasonOf(
  latitude: number,
  month: number,
): 'spring' | 'summer' | 'autumn' | 'winter' | undefined {
  if (!Number.isInteger(month) || month < 1 || month > 12) return undefined;
  if (latitudeBandOf(latitude) === 'tropical') return undefined;
  const north = [
    'winter',
    'winter',
    'spring',
    'spring',
    'spring',
    'summer',
    'summer',
    'summer',
    'autumn',
    'autumn',
    'autumn',
    'winter',
  ] as const;
  const idx = month - 1;
  const season = north[idx]!;
  if (latitude >= 0) return season;
  const flip = { winter: 'summer', summer: 'winter', spring: 'autumn', autumn: 'spring' } as const;
  return flip[season];
}

/**
 * Köppen-Geiger class from twelve monthly mean temperatures (°C) and rainfalls (mm), by the
 * published rules (Peel et al. 2007, as used by Beck et al. 2018). Returns undefined if the input
 * is not twelve finite months.
 */
export function classifyKoppen(
  meanTempC: number[],
  rainMm: number[],
  latitude: number,
): string | undefined {
  if (meanTempC.length !== 12 || rainMm.length !== 12) return undefined;
  if (![...meanTempC, ...rainMm].every((n) => Number.isFinite(n)) || rainMm.some((r) => r < 0)) {
    return undefined;
  }
  const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);
  const tAnn = sum(meanTempC) / 12;
  const tMax = Math.max(...meanTempC);
  const tMin = Math.min(...meanTempC);
  const pAnn = sum(rainMm);
  const pMin = Math.min(...rainMm);
  const north = latitude >= 0;
  const summerIdx = north ? [3, 4, 5, 6, 7, 8] : [9, 10, 11, 0, 1, 2];
  const winterIdx = north ? [9, 10, 11, 0, 1, 2] : [3, 4, 5, 6, 7, 8];
  const summer = summerIdx.map((i) => rainMm[i]!);
  const winter = winterIdx.map((i) => rainMm[i]!);
  const pSummer = sum(summer);
  const pWinter = sum(winter);
  const psDry = Math.min(...summer);
  const psWet = Math.max(...summer);
  const pwDry = Math.min(...winter);
  const pwWet = Math.max(...winter);

  let pThreshold: number;
  if (pAnn > 0 && pWinter / pAnn >= 0.7) pThreshold = 2 * tAnn;
  else if (pAnn > 0 && pSummer / pAnn >= 0.7) pThreshold = 2 * tAnn + 28;
  else pThreshold = 2 * tAnn + 14;

  // B: dry climates
  if (pAnn < 10 * pThreshold) {
    const first = pAnn <= 5 * pThreshold ? 'BW' : 'BS';
    return first + (tAnn >= 18 ? 'h' : 'k');
  }
  // A: tropical
  if (tMin >= 18) {
    if (pMin >= 60) return 'Af';
    return pAnn >= 25 * (100 - pMin) ? 'Am' : 'Aw';
  }
  // E: polar
  if (tMax <= 10) return tMax > 0 ? 'ET' : 'EF';

  const group = tMin > 0 ? 'C' : 'D';
  const second = psDry < 40 && psDry < pwWet / 3 ? 's' : pwDry < psWet / 10 ? 'w' : 'f';
  const monthsOver10 = meanTempC.filter((t) => t >= 10).length;
  let third: string;
  if (tMax >= 22) third = 'a';
  else if (monthsOver10 >= 4) third = 'b';
  else if (group === 'D' && tMin <= -38) third = 'd';
  else third = 'c';
  return `${group}${second}${third}`;
}

// ---------- turning reference records into context ----------

const candidates = (input: FieldInput | undefined): ContextValue[] =>
  input === undefined ? [] : Array.isArray(input) ? input : [input];

function firstNumber(input: FieldInput | undefined): number | undefined {
  for (const c of candidates(input)) {
    if (
      typeof c.value === 'number' &&
      (c.status === 'confirmed' || c.status === 'user_provided' || c.status === 'derived')
    ) {
      return c.value;
    }
  }
  return undefined;
}

function firstString(input: FieldInput | undefined): string | undefined {
  for (const c of candidates(input)) {
    if (
      typeof c.value === 'string' &&
      (c.status === 'confirmed' || c.status === 'user_provided' || c.status === 'derived')
    ) {
      return c.value;
    }
  }
  return undefined;
}

const derived = (value: Scalar | Scalar[], source: string, observedAt?: string): ContextValue => ({
  value,
  status: 'derived',
  source,
  ...(observedAt ? { observedAt } : {}),
});

const expired = (validUntil: string | undefined, now: Date): boolean => {
  if (!validUntil) return false;
  const end = Date.parse(`${validUntil}T23:59:59Z`);
  return Number.isNaN(end) || end < now.getTime();
};

export interface Enriched {
  context: TripContext;
  /** What was added, for display and audit. Key to value and source. */
  added: Array<{
    field: string;
    value: Scalar | Scalar[] | undefined;
    source: string;
    status: string;
  }>;
}

/**
 * Adds facts derived from reference records to a trip's context. Derived values are extra
 * candidates, never overwrites: a customer's or booking's own answer still wins by source rank.
 * Nothing is added that the records and the context cannot support.
 */
export function enrichContext(context: TripContext, refs: GeoRefs, now: Date): Enriched {
  const trip: Record<string, FieldInput> = { ...context.trip };
  const added: Enriched['added'] = [];
  const add = (field: string, cv: ContextValue) => {
    trip[field] = [...candidates(trip[field]), cv];
    added.push({ field, value: cv.value, source: cv.source, status: cv.status });
  };

  const { airport, country, climate, electrical } = refs;
  if (airport) {
    const src = 'geo:ourairports';
    add('trip.destinationAirport', derived(airport.iata, src));
    add('trip.destinationCountry', derived(airport.country, src));
    add('trip.latitude', derived(airport.latitude, src));
    add('trip.longitude', derived(airport.longitude, src));
    if (airport.elevationM !== undefined) add('trip.elevationM', derived(airport.elevationM, src));
    if (airport.subdivision) add('trip.destinationSubdivision', derived(airport.subdivision, src));
    if (airport.municipality) add('trip.destinationCity', derived(airport.municipality, src));
  }
  if (country) {
    // The country says nothing about latitude: many countries span both hemispheres.
    if (country.region) add('trip.destinationRegion', derived(country.region, 'geo:countries'));
    if (!airport) add('trip.destinationCountry', derived(country.code, 'geo:countries'));
  }

  const destCountry = firstString(trip['trip.destinationCountry']);
  const originCountry = firstString(trip['trip.originCountry']);
  if (destCountry && originCountry) {
    const stated = candidates(trip['trip.international']).some(
      (c) => typeof c.value === 'boolean' && ['confirmed', 'user_provided'].includes(c.status),
    );
    if (!stated)
      add('trip.international', derived(destCountry !== originCountry, 'engine:countries'));
  }

  const latitude = firstNumber(trip['trip.latitude']);
  let month = firstNumber(trip['trip.month']);
  if (month === undefined) {
    const start = firstString(trip['trip.startDate']);
    const at = start ? Date.parse(start) : NaN;
    if (!Number.isNaN(at)) {
      month = new Date(at).getUTCMonth() + 1;
      add('trip.month', derived(month, 'engine:dates'));
    }
  }

  if (latitude !== undefined && Math.abs(latitude) <= 90) {
    const hemi = hemisphereOf(latitude);
    if (hemi) add('trip.hemisphere', derived(hemi, 'engine:geometry'));
    add('trip.latitudeBand', derived(latitudeBandOf(latitude), 'engine:geometry'));
    if (month !== undefined) {
      const season = temperateSeasonOf(latitude, month);
      if (season) add('trip.temperateSeason', derived(season, 'engine:geometry'));
    }
  }

  if (climate && climate.months.length === 12) {
    const src = `climate:${climate.source}`;
    if (expired(climate.validUntil, now)) {
      for (const f of [
        'trip.avgTempMaxC',
        'trip.avgTempMinC',
        'trip.avgRainfallMm',
        'trip.koppen',
      ]) {
        add(f, { status: 'stale', source: src });
      }
    } else {
      if (month !== undefined && month >= 1 && month <= 12) {
        const m = climate.months[month - 1]!;
        add('trip.avgTempMaxC', derived(m.tMaxC, src, climate.verifiedOn));
        add('trip.avgTempMinC', derived(m.tMinC, src, climate.verifiedOn));
        add('trip.avgRainfallMm', derived(m.rainMm, src, climate.verifiedOn));
        if (climate.wetMonths)
          add(
            'trip.wetSeason',
            derived(climate.wetMonths.includes(month), src, climate.verifiedOn),
          );
      }
      if (latitude !== undefined) {
        const klass = classifyKoppen(
          climate.months.map((m) => (m.tMaxC + m.tMinC) / 2),
          climate.months.map((m) => m.rainMm),
          latitude,
        );
        if (klass)
          add(
            'trip.koppen',
            derived(klass, `engine:koppen(${climate.source})`, climate.verifiedOn),
          );
      }
    }
  }

  if (electrical) {
    const src = `electrical:${electrical.source}`;
    if (expired(electrical.validUntil, now)) {
      add('trip.plugTypes', { status: 'stale', source: src });
      add('trip.voltageV', { status: 'stale', source: src });
    } else {
      add('trip.plugTypes', derived(electrical.plugTypes, src, electrical.verifiedOn));
      add('trip.voltageV', derived(electrical.voltageV, src, electrical.verifiedOn));
    }
  }

  return { context: { ...context, trip }, added };
}
