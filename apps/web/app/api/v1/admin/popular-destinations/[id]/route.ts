export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { destinationUpdateSchema } from '@izhinga/contracts';
import { deleteDestination, updateDestination } from '@izhinga/database';
import { Types } from 'mongoose';
import { idParam, noContent, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toDestinationDto } from '@/lib/destination-dto';
import { ensureMongo } from '@/lib/runtime';

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const { expectedVersion, ...input } = await readJson(ctx.req, destinationUpdateSchema);
  await ensureMongo();
  const updated = await updateDestination(id, input, expectedVersion, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { destination: toDestinationDto(updated) });
});

export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  await ensureMongo();
  await deleteDestination(id, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return noContent(ctx);
});
