import { hotelSearchSettings } from '@izhinga/config';
import { createTokenManager, type TokenManager } from '@izhinga/hotel-search';
import { getDataKey, getEnv, getLogger } from './runtime';

let manager: TokenManager | undefined;

/** The hotel search settings and sign-in, or undefined while it is not configured. */
export function getHotelSearch() {
  const settings = hotelSearchSettings(getEnv());
  const key = getDataKey();
  if (!settings || !key) return undefined;
  manager ??= createTokenManager({
    authUrl: settings.authUrl,
    dataKey: key,
    onEvent: (event) => getLogger().info({ event }),
  });
  return { settings, manager };
}
