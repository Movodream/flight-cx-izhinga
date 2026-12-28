import { hotelSearchSettings, parseEnv } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import { connectMongo, disconnectMongo, ensureIndexes } from '@izhinga/database';
import { createTokenManager, HotelAuthError } from '@izhinga/hotel-search';
import { parseDataKey } from '@izhinga/security';

/**
 * Connects the hotel search once. Give it a refresh token from a signed-in iZhinga account:
 *   HOTEL_REFRESH_TOKEN=<token> npm run hotel:connect
 * The token is spent straight away for a new pair, so the one you pasted stops working. After that
 * the server renews the pair by itself, just before it expires. Tokens are never printed.
 */
loadRootEnvFile();
const env = parseEnv();
const settings = hotelSearchSettings(env);
const token = process.env.HOTEL_REFRESH_TOKEN?.trim();

if (!settings || !env.CHECKIN_DATA_KEY) {
  console.error('Set HOTEL_AUTH_URL, HOTEL_SEARCH_URL and CHECKIN_DATA_KEY in .env, then retry.');
  process.exit(1);
}
if (!token || token.startsWith('<')) {
  console.error('Set HOTEL_REFRESH_TOKEN to a refresh token for the hotel account, then retry.');
  process.exit(1);
}

await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
await ensureIndexes();
const manager = createTokenManager({
  authUrl: settings.authUrl,
  dataKey: parseDataKey(env.CHECKIN_DATA_KEY),
});
try {
  const pair = await manager.connect(token);
  console.log(`Hotel search connected on database "${env.MONGODB_DB}".`);
  console.log(`  access token valid until  ${pair.accessExpiresAt.toISOString()}`);
  console.log(`  refresh token valid until ${pair.refreshExpiresAt.toISOString()}`);
  console.log('Remove HOTEL_REFRESH_TOKEN from your shell and .env now: it no longer works.');
} catch (err) {
  const code = err instanceof HotelAuthError ? err.code : 'ERROR';
  console.error(
    code === 'NEEDS_LOGIN'
      ? 'The service refused that refresh token. Sign in again and use a fresh one.'
      : 'Could not reach the sign-in service. Nothing was changed.',
  );
  process.exitCode = 1;
} finally {
  await disconnectMongo();
}
