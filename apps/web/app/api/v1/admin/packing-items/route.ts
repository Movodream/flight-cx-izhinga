export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { packingItemInputSchema, packingListQuerySchema } from '@izhinga/contracts';
import { createPackingItem, listPackingItems, type PackingFields } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toPackingDto } from '@/lib/content-dto';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const query = readQuery(ctx.req, packingListQuerySchema);
  await ensureMongo();
  const page = await listPackingItems(query);
  return ok(ctx, { items: page.items.map(toPackingDto), nextCursor: page.nextCursor });
});

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, packingItemInputSchema);
  await ensureMongo();
  const created = await createPackingItem(input as PackingFields, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { item: toPackingDto(created) }, 201);
});
