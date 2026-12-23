export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { climateSchema } from '@izhinga/contracts';
import { deleteClimate, listClimate, saveClimate } from '@izhinga/database';
import { Types } from 'mongoose';
import { z } from 'zod';
import { noContent, ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { profiles: await listClimate() });
});

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, climateSchema);
  await ensureMongo();
  await saveClimate(input, { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId });
  return noContent(ctx);
});

export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const q = readQuery(
    ctx.req,
    z.object({ scope: z.enum(['airport', 'country']), ref: z.string().min(2).max(3) }),
  );
  await ensureMongo();
  await deleteClimate(q.scope, q.ref.toUpperCase(), {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return noContent(ctx);
});
