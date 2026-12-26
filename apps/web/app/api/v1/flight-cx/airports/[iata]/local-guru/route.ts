export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { z } from 'zod';
import { ApiError, ok, readQuery, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { localGuruFor } from '@/lib/local-guru';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo } from '@/lib/runtime';

const querySchema = z.object({
  type: z.enum(['all', 'cafe', 'shop', 'place', 'lounge']).default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/**
 * What the team has checked at and around an airport: cafés, shops, places of interest and lounges,
 * each with the Local Guru insight. Only published entries are returned.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'airport-local-guru', 120, 60);
    const iata = (ctx.params.iata ?? '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(iata)) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const q = readQuery(ctx.req, querySchema);
    await ensureMongo();
    const body = await localGuruFor(iata, q.type, q.limit);
    if (!body) throw new ApiError(404, 'NOT_FOUND', 'Airport not found.');
    return ok(ctx, body, 200, { 'Cache-Control': 'private, max-age=60' });
  },
  { crossOrigin: true },
);
