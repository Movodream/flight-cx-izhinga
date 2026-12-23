export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { publishSchema } from '@izhinga/contracts';
import { NotFoundError, rollbackTo } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** Publishes an earlier version again as a new version. */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const version = Number(ctx.params.version);
  if (!Number.isInteger(version) || version < 1) throw new NotFoundError();
  const { note } = await readJson(ctx.req, publishSchema);
  await ensureMongo();
  const bundle = await rollbackTo(version, note, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { version: bundle.version }, 201);
});
