import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
    SERVICE_NAME: z.string().min(1).default('flight-cx'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    /** Explicit fixture mode. Production and staging refuse it. */
    FIXTURE_MODE: booleanString,

    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must be a mongodb:// URI'),
    MONGODB_DB: z.string().min(1),

    /** Optional locally. Required in staging/production. */
    REDIS_URL: z
      .string()
      .regex(/^rediss?:\/\//, 'must be a redis:// or rediss:// URL')
      .optional(),

    /** Leave unset for AWS S3. Set only for an S3-compatible service. */
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_BUCKET: z.string().min(3).optional(),
    S3_FORCE_PATH_STYLE: booleanString,

    /**
     * Browser check-in. Each airline is off by default and is switched on from the dashboard.
     * CHECKIN_DATA_KEY is 32 random bytes, base64 encoded. It seals booking details at rest.
     */
    CHECKIN_DATA_KEY: z.string().min(40).max(64).optional(),
    /** Boarding passes are personal documents: they are deleted after this many days. */
    CHECKIN_PASS_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90),
    WEATHER_API_KEY: z.string().trim().min(8).optional(),

    /**
     * iZhinga hotel search (FLT-05). Both are off until set, so a fresh environment never reaches the
     * live service by accident. The sign-in tokens are not here: they are renewed by the server and
     * kept sealed in the database (see `npm run hotel:connect`).
     */
    HOTEL_AUTH_URL: z.url().optional(),
    HOTEL_SEARCH_URL: z.url().optional(),

    /**
     * Flight tracking (FLT-06, FLT-07). The provider is "mock" until Cirium access is granted and its
     * real responses are checked. Monitoring is off by default. The mock provider and its test
     * signature are refused when APP_ENV is production.
     */
    FLIGHT_PROVIDER: z.enum(['mock', 'cirium', 'none']).default('mock'),
    /**
     * Whether a provider answer we already hold may still be shown when the provider is off, down or
     * its subscription has ended. Set to false where the contract does not allow keeping the data: the
     * status then falls back to the booked schedule only.
     */
    FLIGHT_SERVE_CACHED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    FLIGHT_MONITORING_ENABLED: booleanString,
    FLIGHT_TRACKING_WINDOW_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    FLIGHT_RECONCILE_INTERVAL_MIN: z.coerce.number().int().min(1).max(1440).default(360),
    /** A snapshot not checked for this long is shown as STALE. */
    FLIGHT_STALE_MINUTES: z.coerce.number().int().min(5).max(1440).default(90),
    /** A departure later than this many minutes is shown as DELAYED. */
    FLIGHT_DELAY_THRESHOLD_MIN: z.coerce.number().int().min(1).max(240).default(15),
    /** Most calls we make to the flight data provider per UTC day. 0 means no cap. */
    FLIGHT_PROVIDER_DAILY_BUDGET: z.coerce.number().int().min(0).max(1_000_000).default(40),
    /** Switches calls to the flight data provider off at once. Incoming callbacks are still accepted. */
    FLIGHT_PROVIDER_KILL_SWITCH: booleanString,
    /**
     * Cirium credentials, as the account shows them: a base URL, an identifier and a secret. Server
     * side only: never in NEXT_PUBLIC, never logged, never committed. Needed when FLIGHT_PROVIDER is
     * "cirium".
     */
    CIRIUM_API_BASE_URL: z.url().optional(),
    CIRIUM_API_IDENTIFIER: z.string().trim().min(1).optional(),
    CIRIUM_API_SECRET: z.string().trim().min(1).optional(),
    /** Public HTTPS address of our FLT-07 webhook, given to Cirium as the place to send alerts. */
    CIRIUM_WEBHOOK_URL: z.url({ protocol: /^https$/ }).optional(),
    /** Secret Cirium signs alert callbacks with. Without it every callback is refused. */
    CIRIUM_WEBHOOK_KEY: z.string().trim().min(8).optional(),
    /**
     * Our own secret, attached to each alert rule and echoed back by Cirium. Used while Cirium cannot
     * sign callbacks for us. Callbacks are then only hints: the real data is fetched from Cirium.
     * Use a long random value (at least 24 characters). Never reuse another secret.
     */
    CIRIUM_WEBHOOK_TOKEN: z.string().trim().min(24).optional(),
    /** Signs mock webhook events for local and staging tests only. */
    FLIGHT_MOCK_WEBHOOK_SECRET: z.string().min(16).optional(),

    /** Comma-separated origins allowed to call the customer packing API from a browser. */
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
    WORKER_HEALTH_PORT: z.coerce.number().int().min(1024).max(65535).default(4001),
  })
  .superRefine((env, ctx) => {
    const deployed = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
    if (deployed && env.FIXTURE_MODE) {
      ctx.addIssue({
        code: 'custom',
        path: ['FIXTURE_MODE'],
        message: 'fixture mode is refused when APP_ENV is staging or production',
      });
    }
    const s3Fields = [env.S3_ACCESS_KEY_ID, env.S3_SECRET_ACCESS_KEY, env.S3_BUCKET];
    if (s3Fields.some(Boolean) && !s3Fields.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_BUCKET'],
        message: 'S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and S3_BUCKET must be set together',
      });
    }
    if (deployed && (!env.REDIS_URL || !s3Fields.every(Boolean))) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'REDIS_URL and the S3 settings are required in staging or production',
      });
    }
    if (Boolean(env.HOTEL_AUTH_URL) !== Boolean(env.HOTEL_SEARCH_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['HOTEL_SEARCH_URL'],
        message: 'HOTEL_AUTH_URL and HOTEL_SEARCH_URL must be set together',
      });
    }
    if (env.HOTEL_AUTH_URL && !env.CHECKIN_DATA_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['CHECKIN_DATA_KEY'],
        message: 'CHECKIN_DATA_KEY is required to keep the hotel search tokens sealed',
      });
    }
    if (
      env.APP_ENV === 'production' &&
      env.FLIGHT_PROVIDER === 'mock' &&
      env.FLIGHT_MONITORING_ENABLED
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['FLIGHT_PROVIDER'],
        message:
          'the mock flight provider cannot be used for monitoring when APP_ENV is production',
      });
    }
    if (
      env.FLIGHT_PROVIDER === 'cirium' &&
      (!env.CIRIUM_API_BASE_URL || !env.CIRIUM_API_IDENTIFIER || !env.CIRIUM_API_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['FLIGHT_PROVIDER'],
        message:
          'FLIGHT_PROVIDER=cirium needs CIRIUM_API_BASE_URL, CIRIUM_API_IDENTIFIER and CIRIUM_API_SECRET',
      });
    }
    if (env.APP_ENV === 'production' && env.FLIGHT_MOCK_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['FLIGHT_MOCK_WEBHOOK_SECRET'],
        message: 'the mock webhook secret is refused when APP_ENV is production',
      });
    }
    if (env.APP_ENV === 'production' && env.NODE_ENV !== 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['NODE_ENV'],
        message: 'NODE_ENV must be production when APP_ENV is production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Storage settings when S3 is configured, otherwise undefined (feature unavailable). */
export function storageSettings(env: Env) {
  if (!env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY || !env.S3_BUCKET) return undefined;
  return {
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    bucket: env.S3_BUCKET,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  };
}

/** Hotel search endpoints when both are configured, otherwise undefined (feature unavailable). */
export function hotelSearchSettings(env: Env) {
  if (!env.HOTEL_AUTH_URL || !env.HOTEL_SEARCH_URL) return undefined;
  return { authUrl: env.HOTEL_AUTH_URL.replace(/\/+$/, ''), searchUrl: env.HOTEL_SEARCH_URL };
}

export class EnvValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

const PUBLIC_SECRET_PATTERN = /(SECRET|KEY|TOKEN|PASSWORD|MONGO|REDIS|S3|PRIVATE)/i;

/** NEXT_PUBLIC_* variables are bundled into browser code, so they must not look like secrets. */
export function findForbiddenPublicVars(source: Record<string, string | undefined>): string[] {
  return Object.keys(source).filter(
    (k) =>
      k.startsWith('NEXT_PUBLIC_') && PUBLIC_SECRET_PATTERN.test(k.slice('NEXT_PUBLIC_'.length)),
  );
}

/**
 * Validate environment. Error messages list variable names and rules only,
 * never the supplied values (which may be secrets).
 */
export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const problems: string[] = [];
  for (const name of findForbiddenPublicVars(source)) {
    problems.push(`${name}: secret-looking variables must not use the NEXT_PUBLIC_ prefix`);
  }
  const result = envSchema.safeParse(source);
  if (!result.success) {
    for (const issue of result.error.issues) {
      problems.push(`${issue.path.join('.') || '(root)'}: ${issue.message}`);
    }
  }
  if (problems.length > 0 || !result.success) throw new EnvValidationError(problems);
  return result.data;
}
