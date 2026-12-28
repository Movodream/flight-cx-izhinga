export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { destinationCities } from '@izhinga/database';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** The cities that have destinations, with their counts and airports, for the filter and the form. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { cities: await destinationCities() });
});
