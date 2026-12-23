import type { HealthCheckResult } from '@izhinga/shared';

export type CheckFn = () => Promise<unknown>;
export type CheckMap = Record<string, CheckFn>;

/** Run checks in parallel with a per-check timeout. Only stable codes are reported, never driver errors. */
export async function runHealthChecks(
  checks: CheckMap,
  timeoutMs = 2000,
  notConfigured: string[] = [],
): Promise<HealthCheckResult[]> {
  const skipped = notConfigured.map((name): HealthCheckResult => ({
    name,
    status: 'skipped',
    latencyMs: 0,
  }));
  const results = await Promise.all(
    Object.entries(checks).map(async ([name, fn]): Promise<HealthCheckResult> => {
      const started = performance.now();
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          fn(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
          }),
        ]);
        return { name, status: 'ok', latencyMs: Math.round(performance.now() - started) };
      } catch (err) {
        return {
          name,
          status: 'fail',
          latencyMs: Math.round(performance.now() - started),
          errorCode: err instanceof Error && err.message === 'timeout' ? 'TIMEOUT' : 'UNAVAILABLE',
        };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return [...results, ...skipped];
}
