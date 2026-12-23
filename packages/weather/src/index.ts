/**
 * Weather facts for a destination, from Open-Meteo (https://open-meteo.com, data CC BY 4.0).
 *
 * Only public coordinates are ever sent: no customer, booking or trip detail leaves the server.
 * Everything here is real observed or forecast data. Nothing is guessed, and a failure is reported
 * as a failure, never filled in. Open-Meteo's free tier is for non-commercial use: before customers
 * depend on it, move to their paid plan by setting WEATHER_API_KEY (see `apiKey` below).
 */

export const WEATHER_ATTRIBUTION = 'Weather data by Open-Meteo.com (CC BY 4.0)';
/** Stored profiles carry this prefix in `source`, so they can be told apart from team-entered ones. */
export const FETCHED_SOURCE_PREFIX = 'Open-Meteo';
export const FORECAST_HORIZON_DAYS = 16;

const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const TIMEOUT_MS = 8_000;
const MAX_BODY_BYTES = 1_500_000;
const NORMAL_YEARS = 10;
const MIN_DAYS_FOR_NORMALS = 3_000;

export type WeatherErrorCode = 'UNAVAILABLE' | 'RATE_LIMITED' | 'BAD_RESPONSE';
export class WeatherError extends Error {
  constructor(
    readonly code: WeatherErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WeatherError';
  }
}

export interface MonthNormal {
  /** Average daytime high, °C. */
  tMaxC: number;
  /** Average night low, °C. */
  tMinC: number;
  /** Average total rainfall for the month, mm. */
  rainMm: number;
}

export interface ClimateNormals {
  /** January to December. */
  months: MonthNormal[];
  /** Plain description of where the numbers came from. */
  source: string;
  fromYear: number;
  toYear: number;
}

export interface ForecastDay {
  date: string;
  tMaxC: number;
  tMinC: number;
  rainMm: number;
}

export interface Forecast {
  days: ForecastDay[];
  summary: string;
}

interface Point {
  latitude: number;
  longitude: number;
}

function checkPoint({ latitude, longitude }: Point): void {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    throw new WeatherError('BAD_RESPONSE', 'The destination has no usable coordinates.');
  }
}

async function getJson(url: URL): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
  } catch {
    throw new WeatherError('UNAVAILABLE', 'The weather service could not be reached.');
  }
  if (res.status === 429) {
    throw new WeatherError('RATE_LIMITED', 'The weather service is busy. Try again shortly.');
  }
  if (!res.ok) {
    throw new WeatherError('UNAVAILABLE', `The weather service answered with ${res.status}.`);
  }
  const text = await res.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new WeatherError('BAD_RESPONSE', 'The weather service sent more than expected.');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new WeatherError('BAD_RESPONSE', 'The weather service sent something unreadable.');
  }
}

function withKey(url: URL): URL {
  const key = process.env.WEATHER_API_KEY?.trim();
  if (key) {
    // Paid plan: same data, a dedicated host, no non-commercial limit.
    url.hostname = `customer-${url.hostname}`;
    url.searchParams.set('apikey', key);
  }
  return url;
}

interface Daily {
  time: string[];
  [variable: string]: Array<number | string | null> | string[];
}

function readDaily(json: unknown, variables: string[]): Daily {
  const daily = (json as { daily?: Daily } | null)?.daily;
  if (!daily || !Array.isArray(daily.time)) {
    throw new WeatherError('BAD_RESPONSE', 'The weather service sent no daily data.');
  }
  for (const v of variables) {
    const series = daily[v];
    if (!Array.isArray(series) || series.length !== daily.time.length) {
      throw new WeatherError('BAD_RESPONSE', 'The weather service sent incomplete data.');
    }
  }
  return daily;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * What a month is normally like at a place: the average high, average low and average total
 * rainfall for each calendar month over the last ten complete years of observed daily weather.
 */
export async function fetchClimateNormals(
  point: Point,
  now: Date = new Date(),
): Promise<ClimateNormals> {
  checkPoint(point);
  const toYear = now.getUTCFullYear() - 1;
  const fromYear = toYear - NORMAL_YEARS + 1;
  const url = withKey(new URL(ARCHIVE_URL));
  url.searchParams.set('latitude', point.latitude.toFixed(4));
  url.searchParams.set('longitude', point.longitude.toFixed(4));
  url.searchParams.set('start_date', `${fromYear}-01-01`);
  url.searchParams.set('end_date', `${toYear}-12-31`);
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,precipitation_sum');
  url.searchParams.set('timezone', 'UTC');

  const daily = readDaily(await getJson(url), [
    'temperature_2m_max',
    'temperature_2m_min',
    'precipitation_sum',
  ]);
  if (daily.time.length < MIN_DAYS_FOR_NORMALS) {
    throw new WeatherError('BAD_RESPONSE', 'Not enough history to work out typical weather.');
  }

  const hi = daily['temperature_2m_max'] as Array<number | null>;
  const lo = daily['temperature_2m_min'] as Array<number | null>;
  const rain = daily['precipitation_sum'] as Array<number | null>;
  const acc = Array.from({ length: 12 }, () => ({
    hiSum: 0,
    hiN: 0,
    loSum: 0,
    loN: 0,
    rainSum: 0,
    rainDays: 0,
    years: new Set<string>(),
  }));
  daily.time.forEach((date, i) => {
    const month = Number(String(date).slice(5, 7)) - 1;
    const m = acc[month];
    if (!m) return;
    const h = hi[i];
    const l = lo[i];
    const r = rain[i];
    if (isNum(h)) {
      m.hiSum += h;
      m.hiN++;
    }
    if (isNum(l)) {
      m.loSum += l;
      m.loN++;
    }
    if (isNum(r)) {
      m.rainSum += r;
      m.rainDays++;
      m.years.add(String(date).slice(0, 4));
    }
  });

  const months = acc.map((m) => {
    // A month with too little data would be a guess, so refuse rather than average a few days.
    if (m.hiN < 200 || m.loN < 200 || m.rainDays < 200 || m.years.size === 0) {
      throw new WeatherError('BAD_RESPONSE', 'The weather history had gaps.');
    }
    return {
      tMaxC: round1(m.hiSum / m.hiN),
      tMinC: round1(m.loSum / m.loN),
      rainMm: Math.round(m.rainSum / m.years.size),
    };
  });
  return {
    months,
    fromYear,
    toYear,
    source: `${FETCHED_SOURCE_PREFIX}, ${fromYear} to ${toYear} average`,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = 86_400_000;

/** The forecast for the trip dates, but only when they fall inside the forecast window. */
export async function fetchForecast(
  point: Point,
  startDate: string,
  endDate: string,
  now: Date = new Date(),
): Promise<Forecast | undefined> {
  checkPoint(point);
  if (!DATE.test(startDate) || !DATE.test(endDate)) return undefined;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = Date.parse(startDate);
  const end = Math.min(Date.parse(endDate), today + (FORECAST_HORIZON_DAYS - 1) * dayMs);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start || end < today) return undefined;
  if (start > today + (FORECAST_HORIZON_DAYS - 1) * dayMs) return undefined;
  const from = new Date(Math.max(start, today)).toISOString().slice(0, 10);
  const to = new Date(end).toISOString().slice(0, 10);

  const url = withKey(new URL(FORECAST_URL));
  url.searchParams.set('latitude', point.latitude.toFixed(4));
  url.searchParams.set('longitude', point.longitude.toFixed(4));
  url.searchParams.set('start_date', from);
  url.searchParams.set('end_date', to);
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,precipitation_sum');
  url.searchParams.set('timezone', 'auto');
  const daily = readDaily(await getJson(url), [
    'temperature_2m_max',
    'temperature_2m_min',
    'precipitation_sum',
  ]);

  const days: ForecastDay[] = [];
  daily.time.forEach((date, i) => {
    const h = (daily['temperature_2m_max'] as Array<number | null>)[i];
    const l = (daily['temperature_2m_min'] as Array<number | null>)[i];
    const r = (daily['precipitation_sum'] as Array<number | null>)[i];
    if (isNum(h) && isNum(l) && isNum(r)) {
      days.push({ date: String(date), tMaxC: round1(h), tMinC: round1(l), rainMm: round1(r) });
    }
  });
  if (days.length === 0) return undefined;

  const highs = days.map((d) => d.tMaxC);
  const lows = days.map((d) => d.tMinC);
  const wet = days.filter((d) => d.rainMm >= 1).length;
  const range = (a: number[]) => {
    const lowest = Math.round(Math.min(...a));
    const highest = Math.round(Math.max(...a));
    return lowest === highest ? `${lowest}` : `${lowest} to ${highest}`;
  };
  const rainText =
    wet === 0
      ? 'no rain expected'
      : `rain (1 mm or more) expected on ${wet} of ${days.length} days`;
  return {
    days,
    summary: `Highs ${range(highs)}°C, lows ${range(lows)}°C, ${rainText}.`,
  };
}
