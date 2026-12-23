import { parseEnv, storageSettings, type Env } from '@izhinga/config';
import { connectMongo, pingMongo } from '@izhinga/database';
import { createLogger, type CheckMap } from '@izhinga/observability';
import { connectRedis, createRedisConnection, pingRedis } from '@izhinga/queues';
import { parseDataKey } from '@izhinga/security';
import { bucketPinger, createStorageClient } from '@izhinga/storage';
import type { S3Client } from '@aws-sdk/client-s3';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

let redis: Redis | undefined;
let logger: Logger | undefined;
let s3: S3Client | undefined;

/** Env is parsed on first request, not at build time, so `next build` needs no secrets. */
export function getEnv(): Env {
  return parseEnv();
}

export function getMeta() {
  const env = getEnv();
  return { service: `${env.SERVICE_NAME}-web`, fixtureMode: env.FIXTURE_MODE };
}

export function getLogger(): Logger {
  const env = getEnv();
  logger ??= createLogger({ service: `${env.SERVICE_NAME}-web`, level: env.LOG_LEVEL });
  return logger;
}

export async function ensureMongo(): Promise<void> {
  const env = getEnv();
  await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
}

/** Returns undefined when REDIS_URL is not configured (allowed only outside staging/production). */
export async function getRedis(): Promise<Redis | undefined> {
  const url = getEnv().REDIS_URL;
  if (!url) return undefined;
  redis ??= createRedisConnection(url);
  await connectRedis(redis);
  return redis;
}

export function getChecks(): { checks: CheckMap; notConfigured: string[] } {
  const env = getEnv();
  const checks: CheckMap = {
    mongodb: async () => {
      await ensureMongo();
      await pingMongo();
    },
  };
  const notConfigured: string[] = [];

  if (env.REDIS_URL) {
    redis ??= createRedisConnection(env.REDIS_URL);
    const conn = redis;
    checks.redis = () => pingRedis(conn);
  } else notConfigured.push('redis');

  const storage = storageSettings(env);
  if (storage) {
    const s3 = createStorageClient(storage);
    checks.storage = bucketPinger(s3, storage.bucket);
  } else notConfigured.push('storage');

  return { checks, notConfigured };
}

/** Storage client and bucket, or undefined when S3 is not configured yet. */
export function getStorage() {
  const settings = storageSettings(getEnv());
  if (!settings) return undefined;
  s3 ??= createStorageClient(settings);
  return { client: s3, bucket: settings.bucket };
}

/** Key that seals booking details at rest, or undefined when it is not configured. */
export function getDataKey(): Buffer | undefined {
  const raw = getEnv().CHECKIN_DATA_KEY;
  return raw ? parseDataKey(raw) : undefined;
}
