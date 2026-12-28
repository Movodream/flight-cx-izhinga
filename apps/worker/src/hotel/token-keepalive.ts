import { hotelSearchSettings, type Env } from '@izhinga/config';
import { createTokenManager } from '@izhinga/hotel-search';
import { parseDataKey } from '@izhinga/security';
import type { Logger } from 'pino';

const EVERY_MS = 30 * 60 * 1000;

/**
 * Keeps the hotel search signed in while nobody is searching. Every 30 minutes it renews the pair if
 * the access token has under 2 hours left or the refresh token under 3 days left. Renewing returns a
 * new access token and a new refresh token, so the pair never reaches its end. Events only are
 * logged, never a token. Off until the hotel search is configured.
 */
export function startHotelTokenKeepAlive(args: { env: Env; log: Logger }): { stop(): void } | null {
  const { env, log } = args;
  const settings = hotelSearchSettings(env);
  if (!settings || !env.CHECKIN_DATA_KEY) return null;
  const manager = createTokenManager({
    authUrl: settings.authUrl,
    dataKey: parseDataKey(env.CHECKIN_DATA_KEY),
    onEvent: (event) => log.info({ event }),
  });
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function tick(): Promise<void> {
    try {
      const result = await manager.keepAlive();
      if (result === 'needs_login') log.error({ event: 'HOTEL_AUTH_NEEDS_LOGIN_ACTION_REQUIRED' });
      else if (result === 'none') log.warn({ event: 'HOTEL_AUTH_NOT_CONNECTED' });
    } catch (err) {
      log.warn({ event: 'HOTEL_AUTH_KEEPALIVE_FAILED', name: (err as Error).name });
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
