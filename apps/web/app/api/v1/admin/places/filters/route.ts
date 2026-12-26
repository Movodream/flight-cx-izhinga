export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { placeFilterOptions } from '@izhinga/database';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** The airports and cities that have places, for the filters on the Places screen. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, await placeFilterOptions());
});
