export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { destinationSchema } from '@izhinga/contracts';
import { resolveDestination } from '@izhinga/database';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const q = readQuery(ctx.req, destinationSchema);
  await ensureMongo();
  return ok(ctx, await resolveDestination(q));
});
