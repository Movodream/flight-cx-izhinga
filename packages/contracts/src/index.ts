import { z } from 'zod';

export const healthCheckSchema = z.object({
  name: z.string(),
  status: z.enum(['ok', 'fail', 'skipped']),
  latencyMs: z.number().nonnegative(),
  errorCode: z.enum(['TIMEOUT', 'UNAVAILABLE']).optional(),
});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  /** True when running with explicit fixture mode; UI must label it visibly. */
  fixtureMode: z.boolean(),
  asOf: z.iso.datetime(),
  requestId: z.string(),
  checks: z.array(healthCheckSchema),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export * from './auth';
export * from './content';
export * from './checkin';
export * from './checkin-timing';
export * from './packing-masters';
export * from './geography';
export * from './trip-intake';
export * from './destination';
export * from './flight-tracking';
