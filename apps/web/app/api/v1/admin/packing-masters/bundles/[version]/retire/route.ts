export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NotFoundError, setBundleRetired } from '@izhinga/database';
import { Types } from 'mongoose';
import { z } from 'zod';
import { noContent, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const version = Number(ctx.params.version);
  if (!Number.isInteger(version) || version < 1) throw new NotFoundError();
  const { retired } = await readJson(ctx.req, z.object({ retired: z.boolean() }));
  await ensureMongo();
  await setBundleRetired(version, retired, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return noContent(ctx);
});
