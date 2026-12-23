export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { importLegacyItems } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** Copies the existing packing list into the working copy. Safe to run again. */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  await ensureMongo();
  const result = await importLegacyItems({
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, result);
});
