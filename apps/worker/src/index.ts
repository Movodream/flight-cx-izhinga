import { parseEnv, storageSettings } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import { connectMongo, disconnectMongo, pingMongo } from '@izhinga/database';
import { createLogger, type CheckMap } from '@izhinga/observability';
import { createRedisConnection, pingRedis } from '@izhinga/queues';
import { bucketPinger, createStorageClient } from '@izhinga/storage';
import { startHotelTokenKeepAlive } from './hotel/token-keepalive';
import { startFlightTracking } from './tracking/flight-tracking';
import { startBookingRetention } from './storage/booking-retention';
import { startPassRetention } from './storage/retention';
import { startHealthServer } from './health-server';

loadRootEnvFile();
const env = parseEnv();
const service = `${env.SERVICE_NAME}-worker`;
const log = createLogger({ service, level: env.LOG_LEVEL });

await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
const redis = env.REDIS_URL ? createRedisConnection(env.REDIS_URL, { blocking: true }) : undefined;
await redis?.connect();
const storage = storageSettings(env);
const s3 = storage ? createStorageClient(storage) : undefined;
if (!redis) log.warn({ event: 'REDIS_NOT_CONFIGURED' });
if (!s3) log.warn({ event: 'STORAGE_NOT_CONFIGURED' });

let shuttingDown = false;
const server = startHealthServer({
  port: env.WORKER_HEALTH_PORT,
  service,
  fixtureMode: env.FIXTURE_MODE,
  isShuttingDown: () => shuttingDown,
  getChecks: () => {
    const checks: CheckMap = { mongodb: () => pingMongo() };
    const notConfigured: string[] = [];
    if (redis) checks.redis = () => pingRedis(redis);
    else notConfigured.push('redis');
    if (s3 && storage) checks.storage = bucketPinger(s3, storage.bucket);
    else notConfigured.push('storage');
    return { checks, notConfigured };
  },
});

log.info({ event: 'WORKER_STARTED', port: env.WORKER_HEALTH_PORT, fixtureMode: env.FIXTURE_MODE });
if (env.FIXTURE_MODE) log.warn({ event: 'FIXTURE_MODE_ACTIVE' });

// Old boarding passes are deleted after the retention period.
const retention = startPassRetention({ env, log, s3, bucket: storage?.bucket });
// Bookings are deleted 24 hours after the traveller's last arrival.
const bookingRetention = startBookingRetention({ log, s3, bucket: storage?.bucket });

// The hotel search sign-in is renewed before it expires (only when the hotel search is configured).
const hotelKeepAlive = startHotelTokenKeepAlive({ env, log });

// Flight status monitoring (FLT-06, FLT-07). Off until FLIGHT_MONITORING_ENABLED is true.
const flightTracking = startFlightTracking({ env, log });

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ event: 'WORKER_SHUTDOWN_START', signal });
  const forced = setTimeout(() => process.exit(1), 15_000);
  forced.unref();
  retention?.stop();
  bookingRetention.stop();
  hotelKeepAlive?.stop();
  flightTracking?.stop();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await redis?.quit().catch(() => undefined);
  s3?.destroy();
  await disconnectMongo();
  log.info({ event: 'WORKER_SHUTDOWN_COMPLETE' });
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
