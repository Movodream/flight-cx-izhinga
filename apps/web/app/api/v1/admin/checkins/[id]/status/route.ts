export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { checkinStatusChangeSchema } from '@izhinga/contracts';
import { cancelCheckinJob, markCheckinDone, reopenCheckin } from '@izhinga/database';
import { Types } from 'mongoose';
import { idParam, noContent, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/**
 * The team sets the status of a web check-in:
 * - `completed`: done by hand (waiting only),
 * - `waiting`: not done, reopened (from done or cancelled; refused while a boarding pass exists),
 * - `cancelled`: stopped (waiting only).
 * Every change is audited with the person who made it.
 */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const { status } = await readJson(ctx.req, checkinStatusChangeSchema);
  await ensureMongo();
  const actor = { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId };
  if (status === 'completed') {
    await markCheckinDone(id, actor);
    return noContent(ctx);
  }
  if (status === 'cancelled') {
    await cancelCheckinJob(id, actor);
    return noContent(ctx);
  }
  const { restored } = await reopenCheckin(id, actor);
  return ok(ctx, { restored });
});
