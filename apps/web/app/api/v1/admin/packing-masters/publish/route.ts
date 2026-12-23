export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { publishSchema } from '@izhinga/contracts';
import { publishDraft } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const { note } = await readJson(ctx.req, publishSchema);
  await ensureMongo();
  const bundle = await publishDraft(note, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { version: bundle.version }, 201);
});
