export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { cuisineInputSchema } from '@izhinga/contracts';
import { addCustomCuisine, listCuisines } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** The cuisine list a cafe is linked to: the master sheet first, then the ones the team added. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { cuisines: await listCuisines() });
});

/** "Add another": a cuisine the sheet does not have. The same name returns the existing entry. */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, cuisineInputSchema);
  await ensureMongo();
  const res = await addCustomCuisine(input.name, input.group, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, res, res.created ? 201 : 200);
});
