export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { packingItemUpdateSchema } from '@izhinga/contracts';
import { updatePackingItem, type PackingFields } from '@izhinga/database';
import { Types } from 'mongoose';
import { idParam, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toPackingDto } from '@/lib/content-dto';
import { ensureMongo } from '@/lib/runtime';

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const { expectedVersion, ...input } = await readJson(ctx.req, packingItemUpdateSchema);
  await ensureMongo();
  const updated = await updatePackingItem(id, input as PackingFields, expectedVersion, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { item: toPackingDto(updated) });
});
