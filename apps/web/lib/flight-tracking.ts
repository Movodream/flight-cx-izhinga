import {
  linkBookingFlights,
  takeProviderBudget,
  releaseBookingFlights,
  type TrackingEnvironment,
} from '@izhinga/database';
import {
  ciriumProviderFromEnv,
  createMockProvider,
  desiredSegments,
  type EngineSettings,
  type FlightProvider,
  type PlainLeg,
  withBudget,
} from '@izhinga/flight-tracking';
import type { Env } from '@izhinga/config';
import { airportZones } from './airport-zones';
import { getEnv, getLogger } from './runtime';

// One mock provider per process, so rules it creates are remembered between calls.
let cached: FlightProvider | undefined;
let cachedKey = '';

/** The provider this deployment uses, or undefined when none may be used here (mock in production). */
export function getFlightProvider(env: Env = getEnv()): FlightProvider | undefined {
  const key = `${env.FLIGHT_PROVIDER}|${env.APP_ENV}|${env.FLIGHT_MOCK_WEBHOOK_SECRET ?? ''}|${env.CIRIUM_WEBHOOK_KEY ?? ''}|${env.CIRIUM_WEBHOOK_TOKEN ?? ''}|${env.FLIGHT_PROVIDER_DAILY_BUDGET}|${env.FLIGHT_PROVIDER_KILL_SWITCH}`;
  if (env.FLIGHT_PROVIDER === 'none') return undefined;
  if (cached && cachedKey === key) return cached;
  if (env.FLIGHT_PROVIDER === 'mock') {
    if (env.APP_ENV === 'production') return undefined;
    cached = createMockProvider({
      ...(env.FLIGHT_MOCK_WEBHOOK_SECRET ? { webhookSecret: env.FLIGHT_MOCK_WEBHOOK_SECRET } : {}),
    });
  } else
    cached = withBudget(ciriumProviderFromEnv(env), {
      take: () =>
        takeProviderBudget({
          environment: env.APP_ENV,
          provider: 'cirium',
          cap: env.FLIGHT_PROVIDER_DAILY_BUDGET,
          now: new Date(),
        }),
      killed: () => env.FLIGHT_PROVIDER_KILL_SWITCH,
      alert: (event, data) => getLogger().error({ event, ...data }),
    });
  cachedKey = key;
  return cached;
}

export const trackingEnvironment = (env: Env = getEnv()): TrackingEnvironment => env.APP_ENV;

export function engineSettings(env: Env, provider: FlightProvider): EngineSettings {
  const log = getLogger();
  return {
    environment: trackingEnvironment(env),
    provider,
    windowHours: env.FLIGHT_TRACKING_WINDOW_HOURS,
    reconcileMinutes: env.FLIGHT_RECONCILE_INTERVAL_MIN,
    graceHours: 3,
    log: (event, data) => log.info({ event, ...data }),
  };
}

/**
 * Links a booking's segments to their shared flights. It runs after the booking is stored and can
 * never make FLT-01 fail: a problem is logged as a code and the next send tries again.
 */
export async function trackBookingFlights(
  bookingId: string,
  legs: PlainLeg[],
  purgeAfter: Date,
): Promise<void> {
  try {
    const env = getEnv();
    const zones = await airportZones(
      legs.flatMap((l) => l.segments.flatMap((s) => [s.from, s.to])),
    );
    const segments = desiredSegments(legs, zones);
    await linkBookingFlights({
      environment: trackingEnvironment(env),
      bookingId,
      segments,
      bookingPurgeAfter: purgeAfter,
    });
  } catch {
    getLogger().warn({ event: 'FLIGHT_LINK_FAILED' });
  }
}

export async function releaseTrackedFlights(bookingId: string): Promise<void> {
  try {
    await releaseBookingFlights(trackingEnvironment(), bookingId);
  } catch {
    getLogger().warn({ event: 'FLIGHT_RELEASE_LINKS_FAILED' });
  }
}
