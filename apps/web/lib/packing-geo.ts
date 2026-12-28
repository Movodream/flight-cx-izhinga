import {
  clearRefCache,
  resolveDestination,
  resolveDestinationRef,
  storeFetchedClimate,
  type DestinationQuery,
} from '@izhinga/database';
import {
  enrichContext,
  type ContextValue,
  type FieldInput,
  type TripContext,
} from '@izhinga/packing-engine';
import {
  fetchClimateNormals,
  fetchForecast,
  FETCHED_SOURCE_PREFIX,
  WEATHER_ATTRIBUTION,
  WeatherError,
  type ForecastDay,
} from '@izhinga/weather';

export interface PlaceReport {
  airportCode?: string;
  airportName?: string;
  city?: string;
  countryCode?: string;
  countryName?: string;
  region?: string;
  latitude?: number;
  longitude?: number;
  elevationM?: number;
}

export interface WeatherReport {
  /** Typical weather, month by month, January to December. */
  climate?: {
    months: Array<{ tMaxC: number; tMinC: number; rainMm: number }>;
    source: string;
    verifiedOn: string;
    /** True when it was looked up during this request rather than read from storage. */
    lookedUpNow: boolean;
  };
  forecast?: { summary: string; days: ForecastDay[] };
  /** Plain words about why something is missing. Absent when everything asked for was found. */
  note?: string;
  attribution?: string;
}

export interface GeoReport {
  /** Plain-words trail of what the reference data matched. */
  trail: string[];
  /** Facts added to the trip, with where each came from. */
  added: Array<{ field: string; value: unknown; source: string; status: string }>;
  place?: PlaceReport;
  weather?: WeatherReport;
}

const NO_PROFILE_TRAIL = 'No climate profile entered for this place.';
const ONE_YEAR_MS = 365 * 86_400_000;
const FAILURE_PAUSE_MS = 10 * 60_000;
const FORECAST_TTL_MS = 60 * 60_000;
const MAX_CACHED = 300;

/** One lookup per airport at a time, and a pause after a failure, so a slow or down service is not hammered. */
const climateInFlight = new Map<string, Promise<boolean>>();
const climateFailedUntil = new Map<string, number>();
const forecastCache = new Map<
  string,
  { at: number; value: Awaited<ReturnType<typeof fetchForecast>> }
>();

const day = (d: Date) => d.toISOString().slice(0, 10);

function expired(validUntil: string | undefined, now: Date): boolean {
  return validUntil !== undefined && validUntil < day(now);
}

/** The first plain string a trip field carries, from a value or a list of candidates. */
function stringOf(input: FieldInput | undefined): string | undefined {
  const list: ContextValue[] = Array.isArray(input) ? input : input ? [input] : [];
  const hit = list.find((c) => typeof c.value === 'string' && c.value.length > 0);
  return typeof hit?.value === 'string' ? hit.value : undefined;
}

async function ensureClimate(
  iata: string,
  latitude: number,
  longitude: number,
  now: Date,
): Promise<boolean> {
  const running = climateInFlight.get(iata);
  if (running) return running;
  const work = (async () => {
    const normals = await fetchClimateNormals({ latitude, longitude }, now);
    return storeFetchedClimate(iata, {
      months: normals.months,
      source: normals.source,
      verifiedOn: day(now),
      validUntil: day(new Date(now.getTime() + ONE_YEAR_MS)),
    });
  })().finally(() => climateInFlight.delete(iata));
  climateInFlight.set(iata, work);
  return work;
}

async function cachedForecast(
  latitude: number,
  longitude: number,
  start: string,
  end: string,
  now: Date,
) {
  const key = `${latitude.toFixed(2)},${longitude.toFixed(2)},${start},${end}`;
  const hit = forecastCache.get(key);
  if (hit && now.getTime() - hit.at < FORECAST_TTL_MS) return hit.value;
  const value = await fetchForecast({ latitude, longitude }, start, end, now);
  if (forecastCache.size >= MAX_CACHED) forecastCache.clear();
  forecastCache.set(key, { at: now.getTime(), value });
  return value;
}

/**
 * Adds what the reference data and the weather can say about a destination to a trip. With no
 * destination, or one we do not know, the context comes back unchanged: generation never depends
 * on this step, and a weather service being down only means that weather is left unknown.
 */
export async function withGeography(
  context: TripContext,
  destination: DestinationQuery | undefined,
  now: Date,
  /** Customer-facing calls read the reference data through a short cache; the dashboard reads live. */
  cached = false,
): Promise<{ context: TripContext; report: GeoReport }> {
  try {
    const known = destination?.airport || destination?.country;
    const resolved = known
      ? await (cached ? resolveDestinationRef : resolveDestination)(destination)
      : { refs: {}, trail: [] as string[] };
    const { refs } = resolved;
    let trail = resolved.trail;
    const weather: WeatherReport = {};

    const airport = refs.airport;
    if (airport) {
      const ours = refs.climate?.source.startsWith(FETCHED_SOURCE_PREFIX) ?? false;
      const needsLookup = !refs.climate || (ours && expired(refs.climate.validUntil, now));
      const paused = (climateFailedUntil.get(airport.iata) ?? 0) > now.getTime();
      if (needsLookup && paused) {
        weather.note =
          'The weather service did not answer a moment ago. It will be tried again soon.';
      } else if (needsLookup) {
        try {
          const stored = await ensureClimate(
            airport.iata,
            airport.latitude,
            airport.longitude,
            now,
          );
          if (stored) {
            // Read it back through the normal path so the engine sees exactly what is stored.
            if (cached) clearRefCache();
            const again = await resolveDestination(destination ?? { airport: airport.iata });
            if (again.refs.climate) {
              refs.climate = again.refs.climate;
              trail = again.trail;
              weather.climate = {
                months: again.refs.climate.months,
                source: again.refs.climate.source,
                verifiedOn: again.refs.climate.verifiedOn,
                lookedUpNow: true,
              };
            }
          }
        } catch (e) {
          climateFailedUntil.set(airport.iata, now.getTime() + FAILURE_PAUSE_MS);
          weather.note =
            e instanceof WeatherError
              ? `Typical weather could not be looked up: ${e.message}`
              : 'Typical weather could not be looked up just now.';
        }
      }
    } else if (destination?.country) {
      weather.note =
        'A country is too big to have one climate. Enter an airport code to get the weather.';
    }

    if (refs.climate && !weather.climate) {
      weather.climate = {
        months: refs.climate.months,
        source: refs.climate.source,
        verifiedOn: refs.climate.verifiedOn,
        lookedUpNow: false,
      };
    }
    // The "none entered" line would contradict a profile we have just found or fetched.
    if (refs.climate) trail = trail.filter((t) => t !== NO_PROFILE_TRAIL);

    // Month and hemisphere facts work even with no destination record, so always enrich.
    const enriched = enrichContext(context, refs, now);
    let result = enriched.context;
    const added = [...enriched.added];

    const start = stringOf(result.trip['trip.startDate']);
    const end = stringOf(result.trip['trip.endDate']) ?? start;
    if (airport && start && end) {
      try {
        const forecast = await cachedForecast(airport.latitude, airport.longitude, start, end, now);
        if (forecast) {
          const cv: ContextValue = {
            value: forecast.summary,
            status: 'derived',
            source: 'weather:open-meteo',
            observedAt: now.toISOString(),
          };
          const existing = result.trip['trip.forecastSummary'];
          result = {
            ...result,
            trip: {
              ...result.trip,
              'trip.forecastSummary': [
                ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
                cv,
              ],
            },
          };
          added.push({
            field: 'trip.forecastSummary',
            value: forecast.summary,
            source: cv.source,
            status: cv.status,
          });
          weather.forecast = forecast;
        }
      } catch (e) {
        weather.note ??=
          e instanceof WeatherError
            ? `The forecast could not be looked up: ${e.message}`
            : 'The forecast could not be looked up just now.';
      }
    }

    if (weather.climate || weather.forecast) weather.attribution = WEATHER_ATTRIBUTION;
    const place: PlaceReport | undefined =
      airport || refs.country
        ? {
            ...(airport
              ? {
                  airportCode: airport.iata,
                  airportName: airport.name,
                  ...(airport.municipality ? { city: airport.municipality } : {}),
                  latitude: airport.latitude,
                  longitude: airport.longitude,
                  ...(airport.elevationM !== undefined ? { elevationM: airport.elevationM } : {}),
                }
              : {}),
            ...(refs.country
              ? {
                  countryCode: refs.country.code,
                  countryName: refs.country.name,
                  ...(refs.country.region ? { region: refs.country.region } : {}),
                }
              : {}),
          }
        : undefined;

    return {
      context: result,
      report: {
        trail,
        added,
        ...(place ? { place } : {}),
        ...(Object.keys(weather).length ? { weather } : {}),
      },
    };
  } catch {
    // Reference data being unreachable must never stop a checklist from being built.
    return {
      context,
      report: { trail: ['Reference data could not be read, so none was used.'], added: [] },
    };
  }
}
