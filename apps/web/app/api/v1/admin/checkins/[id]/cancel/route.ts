export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { cancelCheckinJob } from '@izhinga/database';
import { Types } from 'mongoose';
import { idParam, noContent, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  await ensureMongo();
  await cancelCheckinJob(id, { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId });
  return noContent(ctx);
});
