export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getBundle, NotFoundError } from '@izhinga/database';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

function versionParam(params: Record<string, string>): number {
  const n = Number(params.version);
  if (!Number.isInteger(n) || n < 1) throw new NotFoundError();
  return n;
}

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  const bundle = await getBundle(versionParam(ctx.params));
  if (!bundle) throw new NotFoundError();
  return ok(ctx, { bundle });
});
