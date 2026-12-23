import { createServer, type Server } from 'node:http';
import { runHealthChecks, type CheckMap } from '@izhinga/observability';

export function startHealthServer(options: {
  port: number;
  service: string;
  fixtureMode: boolean;
  getChecks: () => { checks: CheckMap; notConfigured: string[] };
  isShuttingDown: () => boolean;
}): Server {
  const server = createServer(async (req, res) => {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };
    if (req.url === '/health/live') {
      res.writeHead(200, headers).end(JSON.stringify({ status: 'ok', service: options.service }));
      return;
    }
    if (req.url === '/health/ready') {
      if (options.isShuttingDown()) {
        res
          .writeHead(503, headers)
          .end(JSON.stringify({ status: 'draining', service: options.service }));
        return;
      }
      const { checks: map, notConfigured } = options.getChecks();
      const checks = await runHealthChecks(map, 2000, notConfigured);
      const ok = checks.every((c) => c.status !== 'fail');
      res.writeHead(ok ? 200 : 503, headers).end(
        JSON.stringify({
          status: ok ? 'ok' : 'degraded',
          service: options.service,
          fixtureMode: options.fixtureMode,
          checks,
        }),
      );
      return;
    }
    res.writeHead(404, headers).end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
  });
  server.listen(options.port, '0.0.0.0');
  return server;
}
