import type { Env } from '@izhinga/config';
import {
  ciriumProviderFromEnv,
  createMockProvider,
  runTrackingCycle,
  withBudget,
  type FlightProvider,
} from '@izhinga/flight-tracking';
import { takeProviderBudget } from '@izhinga/database';
import type { Logger } from 'pino';

const EVERY_MS = 60_000;

/**
 * Runs the flight tracking pass every minute: apply waiting webhook events, release monitoring that
 * is no longer needed, start monitoring for flights inside the window, re-check due flights.
 * Off unless FLIGHT_MONITORING_ENABLED is true. The mock provider is refused in production by the
 * environment check, so it cannot run there. Only counts and codes are logged.
 */
export function startFlightTracking(args: { env: Env; log: Logger }): { stop(): void } | null {
  const { env, log } = args;
  if (!env.FLIGHT_MONITORING_ENABLED) return null;
  // Booking-only mode: no provider is called and nothing is monitored.
  if (env.FLIGHT_PROVIDER === 'none') {
    log.info({ event: 'FLIGHT_TRACKING_OFF', reason: 'provider_none' });
    return null;
  }
  const alert = (event: string, data?: Record<string, unknown>) => log.error({ event, ...data });
  const provider: FlightProvider =
    env.FLIGHT_PROVIDER === 'cirium'
      ? withBudget(ciriumProviderFromEnv(env), {
          take: () =>
            takeProviderBudget({
              environment: env.APP_ENV,
              provider: 'cirium',
              cap: env.FLIGHT_PROVIDER_DAILY_BUDGET,
              now: new Date(),
            }),
          killed: () => env.FLIGHT_PROVIDER_KILL_SWITCH,
          alert,
        })
      : createMockProvider({
          ...(env.FLIGHT_MOCK_WEBHOOK_SECRET
            ? { webhookSecret: env.FLIGHT_MOCK_WEBHOOK_SECRET }
            : {}),
        });
  const settings = {
    environment: env.APP_ENV,
    provider,
    windowHours: env.FLIGHT_TRACKING_WINDOW_HOURS,
    reconcileMinutes: env.FLIGHT_RECONCILE_INTERVAL_MIN,
    graceHours: 3,
    log: (event: string, data?: Record<string, unknown>) => log.info({ event, ...data }),
    alert,
  };
  log.info({ event: 'FLIGHT_TRACKING_STARTED', provider: provider.name });
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function tick(): Promise<void> {
    try {
      const r = await runTrackingCycle(settings);
      log.info({
        event: 'FLIGHT_TRACKING_PASS',
        events: r.inbox,
        released: r.released.released,
        activated: r.activated.activated,
        checked: r.reconciled.checked,
        failed: r.activated.failed + r.reconciled.failed + r.released.failed,
      });
    } catch (err) {
      log.warn({ event: 'FLIGHT_TRACKING_FAILED', name: (err as Error).name });
    } finally {
      if (!stopped) {
        timer = setTimeout(() => void tick(), EVERY_MS);
        timer.unref();
      }
    }
  }
  void tick();
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
