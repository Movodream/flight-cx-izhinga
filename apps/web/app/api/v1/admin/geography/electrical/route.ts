export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { electricalSchema } from '@izhinga/contracts';
import { deleteElectrical, listElectrical, saveElectrical } from '@izhinga/database';
import { Types } from 'mongoose';
import { z } from 'zod';
import { noContent, ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { profiles: await listElectrical() });
});

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, electricalSchema);
  await ensureMongo();
  await saveElectrical(input, { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId });
  return noContent(ctx);
});

export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const q = readQuery(ctx.req, z.object({ country: z.string().regex(/^[A-Za-z]{2}$/) }));
  await ensureMongo();
  await deleteElectrical(q.country.toUpperCase(), {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return noContent(ctx);
});
