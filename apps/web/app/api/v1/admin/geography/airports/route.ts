export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { searchAirports } from '@izhinga/database';
import { z } from 'zod';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const { q } = readQuery(ctx.req, z.object({ q: z.string().max(60).default('') }));
  await ensureMongo();
  return ok(ctx, { airports: await searchAirports(q) });
});
