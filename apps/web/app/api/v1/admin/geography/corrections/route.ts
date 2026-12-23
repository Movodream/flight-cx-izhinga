export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { airportCorrectionSchema } from '@izhinga/contracts';
import { deleteCorrection, listCorrections, saveCorrection } from '@izhinga/database';
import { Types } from 'mongoose';
import { z } from 'zod';
import { noContent, ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  return ok(ctx, { corrections: await listCorrections() });
});

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, airportCorrectionSchema);
  await ensureMongo();
  await saveCorrection(input, { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId });
  return noContent(ctx);
});

export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const q = readQuery(ctx.req, z.object({ iata: z.string().regex(/^[A-Za-z]{3}$/) }));
  await ensureMongo();
  await deleteCorrection(q.iata.toUpperCase(), {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return noContent(ctx);
});
