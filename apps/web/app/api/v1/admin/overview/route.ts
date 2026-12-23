export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { getOverview } from '@/lib/overview';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  return ok(ctx, await getOverview());
});
