import { healthResponseSchema, type HealthResponse } from '@izhinga/contracts';
import { runHealthChecks, requestIdFrom, type CheckMap } from '@izhinga/observability';
import type { HealthCheckResult } from '@izhinga/shared';

const HEADERS = { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json' };

export function buildHealthResponse(input: {
  service: string;
  fixtureMode: boolean;
  requestId: string;
  checks: HealthCheckResult[];
}): HealthResponse {
  return healthResponseSchema.parse({
    status: input.checks.every((c) => c.status !== 'fail') ? 'ok' : 'degraded',
    service: input.service,
    fixtureMode: input.fixtureMode,
    asOf: new Date().toISOString(),
    requestId: input.requestId,
    checks: input.checks,
  });
}

export function createLiveHandler(getMeta: () => { service: string; fixtureMode: boolean }) {
  return async (req: Request): Promise<Response> => {
    const requestId = requestIdFrom(req.headers.get('x-request-id'));
    const body = buildHealthResponse({ ...getMeta(), requestId, checks: [] });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { ...HEADERS, 'X-Request-Id': requestId },
    });
  };
}

export function createReadyHandler(
  getMeta: () => { service: string; fixtureMode: boolean },
  getChecks: () => { checks: CheckMap; notConfigured: string[] },
) {
  return async (req: Request): Promise<Response> => {
    const requestId = requestIdFrom(req.headers.get('x-request-id'));
    const { checks: map, notConfigured } = getChecks();
    const checks = await runHealthChecks(map, 2000, notConfigured);
    const body = buildHealthResponse({ ...getMeta(), requestId, checks });
    return new Response(JSON.stringify(body), {
      status: body.status === 'ok' ? 200 : 503,
      headers: { ...HEADERS, 'X-Request-Id': requestId },
    });
  };
}
