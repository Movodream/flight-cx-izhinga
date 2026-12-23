export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { listBundles } from '@izhinga/database';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { items: await listBundles() });
});
